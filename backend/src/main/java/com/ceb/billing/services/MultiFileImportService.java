package com.ceb.billing.services;

import com.ceb.billing.entities.*;
import com.ceb.billing.repositories.*;
import com.ceb.billing.models.ExcelValidationError;
import org.apache.poi.ss.usermodel.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Orchestrates the 3-step Excel import workflow using the robust auto-detection
 * engine of PreviewService.java:
 *   Step 1 — Master Data (customer profiles)
 *   Step 2 — CEB Assist  (previous / current reading dates)
 *   Step 3 — NGEN        (kWh import/export, calculations, set-off)
 */
@Service
@SuppressWarnings({"null", "unused"})
public class MultiFileImportService {

    @Autowired private ImportSessionRepository sessionRepository;
    @Autowired private CustomerRepository customerRepository;
    @Autowired private BillingRecordRepository billingRecordRepository;
    @Autowired private CostCodeRepository costCodeRepository;
    @Autowired private NetTypeRepository netTypeRepository;
    @Autowired private ExpenseCodeRepository expenseCodeRepository;
    @Autowired private AuditLogService auditLogService;
    @Autowired private PreviewService previewService;
    @Autowired private ExcelValidationService excelValidationService;
    @Autowired private UploadHistoryRepository uploadHistoryRepository;
    @Autowired private BillingUploadStagingRepository billingUploadStagingRepository;
    // unused repository
    @Autowired private StagingChangeLogRepository stagingChangeLogRepository;
    @Autowired(required = false) @org.springframework.context.annotation.Lazy private CustomerHashIndexService customerHashIndexService;
    @Autowired(required = false) private org.springframework.context.ApplicationEventPublisher eventPublisher;
    @Autowired private org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    // Fast in-memory preview cache for all import steps keyed by file MD5 / sessionId / filename
    private static final Map<String, List<Map<String, Object>>> MASTER_PREVIEW_ROWS_CACHE = new java.util.concurrent.ConcurrentHashMap<>();
    private static final Map<String, List<Map<String, Object>>> CEB_PREVIEW_ROWS_CACHE = new java.util.concurrent.ConcurrentHashMap<>();
    private static final Map<String, List<Map<String, Object>>> NGEN_PREVIEW_ROWS_CACHE = new java.util.concurrent.ConcurrentHashMap<>();
    private static final Map<String, List<Map<String, Object>>> NPAY_PREVIEW_ROWS_CACHE = new java.util.concurrent.ConcurrentHashMap<>();
    private static final Map<String, String> DATE_PARSE_CACHE = new java.util.concurrent.ConcurrentHashMap<>(512);
    private static final Map<String, String> LCODE_CACHE = new java.util.concurrent.ConcurrentHashMap<>(64);
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    private static final java.time.format.DateTimeFormatter[] STATIC_DATE_FORMATTERS = new java.time.format.DateTimeFormatter[]{
            java.time.format.DateTimeFormatter.ISO_LOCAL_DATE,
            java.time.format.DateTimeFormatter.ofPattern("M/d/yyyy"),
            java.time.format.DateTimeFormatter.ofPattern("d/M/yyyy"),
            java.time.format.DateTimeFormatter.ofPattern("MM/dd/yyyy"),
            java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"),
            java.time.format.DateTimeFormatter.ofPattern("dd-MM-yyyy"),
            java.time.format.DateTimeFormatter.ofPattern("MM-dd-yyyy"),
            java.time.format.DateTimeFormatter.ofPattern("yyyy/MM/dd"),
            java.time.format.DateTimeFormatter.ofPattern("yyyy.MM.dd"),
            java.time.format.DateTimeFormatter.ofPattern("dd.MM.yyyy"),
            java.time.format.DateTimeFormatter.ofPattern("yyyy.M.d"),
            java.time.format.DateTimeFormatter.ofPattern("d.M.yyyy")
    };

    private String computeFileHash(byte[] bytes) {
        if (bytes == null || bytes.length == 0) return "";
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
            byte[] digest = md.digest(bytes);
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(java.util.Arrays.hashCode(bytes));
        }
    }

    private String deriveLCodeFast(String solarType, String tariffType) {
        String key = (solarType != null ? solarType.trim().toUpperCase() : "") + "::"
                   + (tariffType != null ? tariffType.trim().toUpperCase() : "");
        return LCODE_CACHE.computeIfAbsent(key, k -> ExcelValidationService.deriveLCode(solarType, tariffType));
    }

    // ════════════════════════════════════════════════════════════════════
    //  STEP 1 — MASTER DATA
    // ════════════════════════════════════════════════════════════════════

    public Map<String, Object> previewMasterData(byte[] fileBytes, String filename) throws Exception {
        return previewMasterData(fileBytes, filename, null);
    }

    public Map<String, Object> previewMasterData(byte[] fileBytes, String filename, String username) throws Exception {
        ensureReferenceDataLoaded();
        List<Map<String, Object>> rows = new ArrayList<>();
        List<String> globalErrors = new ArrayList<>();
        int errorCount = 0;

        try (InputStream is = new ByteArrayInputStream(fileBytes);
             Workbook workbook = WorkbookFactory.create(is)) {

            Sheet sheet = workbook.getSheetAt(0);
            int headerRowIdx = previewService.findHeaderRowIndex(sheet);
            Map<String, Integer> colMap = previewService.autoDetectColumns(sheet, headerRowIdx);

            // Safety fallback 1: Inspect content if tarifftype not found by header
            if (!colMap.containsKey("tarifftype")) {
                int contentCol = previewService.detectTariffTypeByContent(sheet, headerRowIdx, colMap);
                if (contentCol != -1) {
                    colMap.put("tarifftype", contentCol);
                }
            }
            // Safety fallback 2: If still not found, check if billingmode (Exp Code) is present to derive it
            if (!colMap.containsKey("tarifftype") && colMap.containsKey("billingmode")) {
                colMap.put("tarifftype", colMap.get("billingmode"));
            }

            List<String> missingCols = new ArrayList<>();
            for (String required : Arrays.asList("accountno", "customername", "customeraddress",
                    "mobileno", "panelcapacity", "agreementdate", "bankcode", "bankaccountno",
                    "solartype", "unitcost", "tarifftype")) {
                if (!colMap.containsKey(required)) missingCols.add(required);
            }
            if (!missingCols.isEmpty()) {
                List<String> displayNames = new ArrayList<>();
                for (String col : missingCols) {
                    displayNames.add(getStep1ColumnDisplayName(col));
                }
                globalErrors.add("Missing required columns: " + displayNames);
            }

            boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
            int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
            int lastRow = sheet.getLastRowNum();

            for (int r = dataStart; r <= lastRow; r++) {
                Row row = sheet.getRow(r);
                if (row == null || isRowEmpty(row)) continue;

                try {
                    Map<String, Object> rowData = new LinkedHashMap<>();
                    rowData.put("rowNum", r + 1);
                    rowData.put("accountNo",       strVal(row, colMap.get("accountno")));
                    rowData.put("customerName",    strVal(row, colMap.get("customername")));
                    rowData.put("customerAddress", strVal(row, colMap.get("customeraddress")));
                    rowData.put("refNo",           strVal(row, colMap.get("refno")));
                    rowData.put("costCode",        strVal(row, colMap.get("costcode")));
                    rowData.put("mobileNo",        strVal(row, colMap.get("mobileno")));
                    rowData.put("panelCapacity",   numVal(row, colMap.get("panelcapacity")));
                    rowData.put("agreementDate",   dateStr(row, colMap.get("agreementdate")));
                    rowData.put("bankCode",        strVal(row, colMap.get("bankcode")));
                    rowData.put("branchCode",      strVal(row, colMap.get("branchcode")));
                    rowData.put("bankAccountNo",   strVal(row, colMap.get("bankaccountno")));
                    String solarType = ExcelValidationService.normalizeSolarType(strVal(row, colMap.get("solartype")));
                    String rawTariff = strVal(row, colMap.get("tarifftype"));
                    if ((rawTariff == null || rawTariff.trim().isEmpty()) && colMap.containsKey("billingmode")) {
                        rawTariff = strVal(row, colMap.get("billingmode"));
                    }
                    String tariffType = ExcelValidationService.normalizeTariffType(rawTariff);
                    String billingMode = deriveLCodeFast(solarType, tariffType);
                    rowData.put("solarType",       solarType);
                    rowData.put("unitRate",        numVal(row, colMap.get("unitcost"))); // maps unitrate/unitcost
                    rowData.put("tariffType",      tariffType);
                    rowData.put("billingMode",     billingMode);

                    List<String> rowErrors = validateMasterDataRow(rowData);
                    rowData.put("errors", rowErrors);
                    rowData.put("status", rowErrors.isEmpty() ? "VALID" : "ERROR");
                    rows.add(rowData);
                } catch (Exception rowEx) {
                    // Single row failure must not crash the entire preview
                    Map<String, Object> errorRow = new LinkedHashMap<>();
                    errorRow.put("rowNum", r + 1);
                    errorRow.put("accountNo", strVal(row, colMap.get("accountno")));
                    errorRow.put("errors", List.of("Row processing failed: " + rowEx.getMessage()));
                    errorRow.put("status", "ERROR");
                    rows.add(errorRow);
                }
            }
        }

        // Run fast in-memory duplicate detection
        detectDuplicates(rows, "Master Data");

        errorCount = 0;
        int warningCount = 0;
        int duplicateCount = 0;
        int validCount = 0;
        for (Map<String, Object> r : rows) {
            String status = (String) r.get("status");
            if ("ERROR".equals(status)) {
                errorCount++;
            } else if ("WARNING".equals(status)) {
                warningCount++;
            } else if ("DUPLICATE".equals(status)) {
                duplicateCount++;
            } else if ("VALID".equals(status)) {
                validCount++;
            }
        }

        // Cache parsed preview rows in fast in-memory Hash Map for immediate O(1) Proceed step
        String fHash = computeFileHash(fileBytes);
        if (!fHash.isEmpty()) {
            MASTER_PREVIEW_ROWS_CACHE.put(fHash, rows);
        }
        if (filename != null && !filename.trim().isEmpty()) {
            MASTER_PREVIEW_ROWS_CACHE.put(filename.trim(), rows);
        }
        if (username != null && !username.trim().isEmpty()) {
            MASTER_PREVIEW_ROWS_CACHE.put(username.trim() + "-MASTER", rows);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("filename", filename);
        result.put("fileType", "MASTER_DATA");
        result.put("totalRows", rows.size());
        result.put("validCount", validCount);
        result.put("warningCount", warningCount);
        result.put("duplicateCount", duplicateCount);
        result.put("errorCount", errorCount);
        result.put("rows", rows);
        result.put("globalErrors", globalErrors);
        return result;
    }

    @Transactional
    public Map<String, Object> approveMasterData(byte[] fileBytes, String filename, String username,
                                                  Map<String, Map<String, Object>> corrections,
                                                  String billingMonth, String division) throws Exception {
        ensureReferenceDataLoaded();
        List<Map<String, Object>> cachedRows = new ArrayList<>();
        int skippedRows = 0;

        // FAST PATH VIA HASHING:
        // Check if pre-parsed rows from previewMasterData are available in the in-memory cache
        List<Map<String, Object>> previewRows = null;
        if (username != null) {
            previewRows = MASTER_PREVIEW_ROWS_CACHE.get(username.trim() + "-MASTER");
        }
        if (previewRows == null && fileBytes != null) {
            previewRows = MASTER_PREVIEW_ROWS_CACHE.get(computeFileHash(fileBytes));
        }
        if (previewRows == null && filename != null) {
            previewRows = MASTER_PREVIEW_ROWS_CACHE.get(filename.trim());
        }

        if (previewRows != null && !previewRows.isEmpty()) {
            for (Map<String, Object> origRow : previewRows) {
                String accountNo = strVal(origRow.get("accountNo"));
                String rowNumStr = String.valueOf(origRow.get("rowNum"));

                Map<String, Object> corr = null;
                if (corrections != null) {
                    if (corrections.containsKey(rowNumStr)) {
                        corr = corrections.get(rowNumStr);
                    } else if (accountNo != null && !accountNo.trim().isEmpty() && corrections.containsKey(accountNo.trim())) {
                        corr = corrections.get(accountNo.trim());
                    }
                }

                if (corr != null && corr.containsKey("accountNo")) {
                    accountNo = (String) corr.get("accountNo");
                }

                // Skip rows that are permanently deleted
                if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                    String displayAcct = (accountNo != null && !accountNo.trim().isEmpty()) ? accountNo.trim() : "[empty]";
                    auditLogService.log("EXCEL_ROW_DELETED", String.format("Master Data Row %s (Account %s) excluded from batch during import.", rowNumStr, displayAcct));
                    skippedRows++;
                    continue;
                }

                if (accountNo == null || accountNo.trim().isEmpty()) {
                    skippedRows++;
                    continue;
                }
                accountNo = accountNo.trim();

                Map<String, Object> cachedRow = new LinkedHashMap<>(origRow);
                cachedRow.put("accountNo", accountNo);

                if (corr != null) {
                    if (corr.containsKey("customerName"))    cachedRow.put("customerName", corr.get("customerName"));
                    if (corr.containsKey("customerAddress")) cachedRow.put("customerAddress", corr.get("customerAddress"));
                    if (corr.containsKey("refNo"))           cachedRow.put("refNo", corr.get("refNo"));
                    if (corr.containsKey("mobileNo"))        cachedRow.put("mobileNo", corr.get("mobileNo"));
                    if (corr.containsKey("panelCapacity"))   cachedRow.put("panelCapacity", parseDouble(corr.get("panelCapacity")));
                    if (corr.containsKey("agreementDate"))   cachedRow.put("agreementDate", corr.get("agreementDate"));
                    if (corr.containsKey("bankCode"))        cachedRow.put("bankCode", corr.get("bankCode"));
                    if (corr.containsKey("branchCode"))      cachedRow.put("branchCode", corr.get("branchCode"));
                    if (corr.containsKey("bankAccountNo"))   cachedRow.put("bankAccountNo", corr.get("bankAccountNo"));
                    if (corr.containsKey("solarType"))       cachedRow.put("solarType", ExcelValidationService.normalizeSolarType((String) corr.get("solarType")));
                    if (corr.containsKey("unitRate"))        cachedRow.put("unitRate", parseDouble(corr.get("unitRate")));
                    if (corr.containsKey("tariffType"))      cachedRow.put("tariffType", ExcelValidationService.normalizeTariffType((String) corr.get("tariffType")));
                    if (corr.containsKey("costCode"))        cachedRow.put("costCode", corr.get("costCode"));

                    String sType = (String) cachedRow.get("solarType");
                    String tType = (String) cachedRow.get("tariffType");
                    cachedRow.put("billingMode", deriveLCodeFast(sType, tType));
                }

                // If row had corrections, re-evaluate validationStatus
                List<String> rowErrors;
                if (corr != null) {
                    rowErrors = validateMasterDataRow(cachedRow);
                } else {
                    Object errObj = origRow.get("errors");
                    if (errObj instanceof List<?> errors) {
                        rowErrors = errors.stream().map(String.class::cast).toList();
                    } else {
                        rowErrors = Collections.emptyList();
                    }
                }

                if (rowErrors == null || rowErrors.isEmpty()) {
                    cachedRow.put("validationStatus", "VALID");
                    cachedRow.put("validationErrors", "");
                } else {
                    cachedRow.put("validationStatus", "PENDING");
                    cachedRow.put("validationErrors", String.join("; ", rowErrors));
                }

                cachedRows.add(cachedRow);
            }
        } else {
            // FALLBACK PATH: parse workbook if cache miss
            try (InputStream is = new ByteArrayInputStream(fileBytes);
                 Workbook workbook = WorkbookFactory.create(is)) {

                Sheet sheet = workbook.getSheetAt(0);
                int headerRowIdx = previewService.findHeaderRowIndex(sheet);
                Map<String, Integer> colMap = previewService.autoDetectColumns(sheet, headerRowIdx);

                if (!colMap.containsKey("tarifftype")) {
                    int contentCol = previewService.detectTariffTypeByContent(sheet, headerRowIdx, colMap);
                    if (contentCol != -1) {
                        colMap.put("tarifftype", contentCol);
                    }
                }
                if (!colMap.containsKey("tarifftype") && colMap.containsKey("billingmode")) {
                    colMap.put("tarifftype", colMap.get("billingmode"));
                }

                boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
                int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
                int lastRow = sheet.getLastRowNum();

                for (int r = dataStart; r <= lastRow; r++) {
                    Row row = sheet.getRow(r);
                    if (row == null || isRowEmpty(row)) continue;

                    String accountNo = strVal(row, colMap.get("accountno"));
                    String rowNumStr = String.valueOf(r + 1);

                    Map<String, Object> corr = null;
                    if (corrections != null) {
                        if (corrections.containsKey(rowNumStr)) {
                            corr = corrections.get(rowNumStr);
                        } else if (accountNo != null && !accountNo.trim().isEmpty() && corrections.containsKey(accountNo.trim())) {
                            corr = corrections.get(accountNo.trim());
                        }
                    }

                    if (corr != null && corr.containsKey("accountNo")) accountNo = (String) corr.get("accountNo");

                    if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                        String displayAcct = (accountNo != null && !accountNo.trim().isEmpty()) ? accountNo.trim() : "[empty]";
                        auditLogService.log("EXCEL_ROW_DELETED", String.format("Master Data Row %d (Account %s) excluded from batch during import.", r + 1, displayAcct));
                        skippedRows++;
                        continue;
                    }

                    if (accountNo == null || accountNo.trim().isEmpty()) { skippedRows++; continue; }
                    accountNo = accountNo.trim();

                    String customerName    = strVal(row, colMap.get("customername"));
                    String customerAddress = strVal(row, colMap.get("customeraddress"));
                    String refNo           = strVal(row, colMap.get("refno"));
                    String costCode        = strVal(row, colMap.get("costcode"));
                    String mobileNo        = strVal(row, colMap.get("mobileno"));
                    Double panelCapacity   = numVal(row, colMap.get("panelcapacity"));
                    String agreementDate   = dateStr(row, colMap.get("agreementdate"));
                    String bankCode        = strVal(row, colMap.get("bankcode"));
                    String branchCode      = strVal(row, colMap.get("branchcode"));
                    String bankAccountNo   = strVal(row, colMap.get("bankaccountno"));
                    String solarType       = ExcelValidationService.normalizeSolarType(strVal(row, colMap.get("solartype")));
                    Double unitRate        = numVal(row, colMap.get("unitcost"));
                    String rawTariff       = strVal(row, colMap.get("tarifftype"));
                    if ((rawTariff == null || rawTariff.trim().isEmpty()) && colMap.containsKey("billingmode")) {
                        rawTariff = strVal(row, colMap.get("billingmode"));
                    }
                    String tariffType      = ExcelValidationService.normalizeTariffType(rawTariff);
                    String billingMode     = deriveLCodeFast(solarType, tariffType);

                    if (corr != null) {
                        if (corr.containsKey("customerName"))    customerName    = (String) corr.get("customerName");
                        if (corr.containsKey("customerAddress")) customerAddress = (String) corr.get("customerAddress");
                        if (corr.containsKey("refNo"))           refNo           = (String) corr.get("refNo");
                        if (corr.containsKey("mobileNo"))        mobileNo        = (String) corr.get("mobileNo");
                        if (corr.containsKey("panelCapacity"))   panelCapacity   = parseDouble(corr.get("panelCapacity"));
                        if (corr.containsKey("agreementDate"))   agreementDate   = (String) corr.get("agreementDate");
                        if (corr.containsKey("bankCode"))        bankCode        = (String) corr.get("bankCode");
                        if (corr.containsKey("branchCode"))      branchCode      = (String) corr.get("branchCode");
                        if (corr.containsKey("bankAccountNo"))   bankAccountNo   = (String) corr.get("bankAccountNo");
                        if (corr.containsKey("solarType"))       solarType       = ExcelValidationService.normalizeSolarType((String) corr.get("solarType"));
                        if (corr.containsKey("unitRate"))        unitRate        = parseDouble(corr.get("unitRate"));
                        if (corr.containsKey("tariffType"))      tariffType      = ExcelValidationService.normalizeTariffType((String) corr.get("tariffType"));
                        if (corr.containsKey("costCode"))        costCode        = (String) corr.get("costCode");
                        billingMode = deriveLCodeFast(solarType, tariffType);
                    }

                    Map<String, Object> cachedRow = new LinkedHashMap<>();
                    cachedRow.put("accountNo", accountNo);
                    cachedRow.put("customerName", customerName);
                    cachedRow.put("customerAddress", customerAddress);
                    cachedRow.put("refNo", refNo);
                    cachedRow.put("costCode", costCode);
                    cachedRow.put("mobileNo", mobileNo);
                    cachedRow.put("panelCapacity", panelCapacity);
                    cachedRow.put("agreementDate", agreementDate);
                    cachedRow.put("bankCode", bankCode);
                    cachedRow.put("branchCode", branchCode);
                    cachedRow.put("bankAccountNo", bankAccountNo);
                    cachedRow.put("solarType", solarType);
                    cachedRow.put("unitRate", unitRate);
                    cachedRow.put("tariffType", tariffType);
                    cachedRow.put("billingMode", billingMode);
                    cachedRow.put("rowNum", r + 1);

                    List<String> rowErrors = validateMasterDataRow(cachedRow);
                    if (rowErrors.isEmpty()) {
                        cachedRow.put("validationStatus", "VALID");
                        cachedRow.put("validationErrors", "");
                    } else {
                        cachedRow.put("validationStatus", "PENDING");
                        cachedRow.put("validationErrors", String.join("; ", rowErrors));
                    }

                    cachedRows.add(cachedRow);
                }
            }
        }

        // Count pending records for audit and response
        int pendingCount = 0;
        for (Map<String, Object> row : cachedRows) {
            if ("PENDING".equals(row.get("validationStatus"))) {
                pendingCount++;
            }
        }

        ImportSession session = findOrCreateSession(username);
        // Bind this import session to the Billing Month + Division selected in the Customer
        // Directory, so the final dataset is saved only to that Month + Division slot.
        if (billingMonth != null && !billingMonth.trim().isEmpty()) {
            session.setBillingMonth(billingMonth.trim());
        }
        if (division != null && !division.trim().isEmpty()) {
            session.setDivision(division.trim());
        }
        saveMasterDataToStaging(session.getId(), cachedRows);

        session.setStage("MASTER_APPROVED");
        session.setMasterCustomerCount(cachedRows.size());
        sessionRepository.save(session);

        auditLogService.log("MASTER_DATA_APPROVED",
                String.format("Master Data staged by %s for session %d. Customers: %d, Pending: %d, Skipped: %d",
                        username, session.getId(), cachedRows.size(), pendingCount, skippedRows));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", session.getId());
        result.put("stage", session.getStage());
        result.put("newCustomers", cachedRows.size());
        result.put("updatedCustomers", 0);
        result.put("skippedRows", skippedRows);
        result.put("pendingCount", pendingCount);
        result.put("totalImported", cachedRows.size());
        result.put("message", String.format("Master Data staged successfully. %d customers cached (%d pending).", cachedRows.size(), pendingCount));
        return result;
    }

    // ════════════════════════════════════════════════════════════════════
    //  STEP 2 — CEB ASSIST
    // ════════════════════════════════════════════════════════════════════

    public Map<String, Object> previewCebAssist(byte[] fileBytes, String filename, Long sessionId) throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();

        try (InputStream is = new ByteArrayInputStream(fileBytes);
             Workbook workbook = WorkbookFactory.create(is)) {

            Sheet sheet = workbook.getSheetAt(0);
            int headerRowIdx = previewService.findHeaderRowIndex(sheet);
            Map<String, Integer> colMap = previewService.autoDetectColumns(sheet, headerRowIdx);

            boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
            int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
            int lastRow = sheet.getLastRowNum();

            for (int r = dataStart; r <= lastRow; r++) {
                Row row = sheet.getRow(r);
                if (row == null || isRowEmpty(row)) continue;

                String accountNo      = strVal(row, colMap.get("accountno"));
                String customerName   = colMap.containsKey("customername") && colMap.get("customername") != null ? strVal(row, colMap.get("customername")) : null;
                String prevDate       = dateStr(row, colMap.get("prevreadingdate"));
                String currDate       = dateStr(row, colMap.get("currreadingdate"));

                String cleanAcc = accountNo != null ? accountNo.trim() : "";

                Map<String, Object> rowData = new LinkedHashMap<>();
                rowData.put("rowNum", r + 1);
                rowData.put("accountNo", cleanAcc);
                rowData.put("customerName", customerName != null ? customerName : "");
                rowData.put("prevReadingDate", prevDate != null ? prevDate : "");
                rowData.put("currReadingDate", currDate != null ? currDate : "");

                List<String> errors = new ArrayList<>();
                List<String> warnings = new ArrayList<>();

                if (cleanAcc.isEmpty()) {
                    errors.add("Account No is missing");
                } else if (!cleanAcc.matches("\\d+")) {
                    errors.add("Invalid Account Number: Only numeric values are allowed.");
                } else if (cleanAcc.length() != 10) {
                    errors.add("Account number must be a valid 10-digit numeric string");
                }

                if (customerName == null || customerName.trim().isEmpty()) {
                    errors.add("Customer Name is missing or empty");
                }
                if (prevDate == null || prevDate.isEmpty()) {
                    errors.add("Previous Reading Date is missing or empty");
                }
                if (currDate == null || currDate.isEmpty()) {
                    errors.add("Current Reading Date is missing or empty");
                }

                rowData.put("errors", errors);
                rowData.put("warnings", warnings);
                rowData.put("status", errors.isEmpty() ? "VALID" : "ERROR");
                rows.add(rowData);
            }
        }

        // Run duplicate detection
        detectDuplicates(rows, "CEB Assist");

        int errorCount = 0;
        int warningCount = 0;
        int duplicateCount = 0;
        int validCount = 0;
        for (Map<String, Object> r : rows) {
            String status = (String) r.get("status");
            if ("ERROR".equals(status)) {
                errorCount++;
            } else if ("WARNING".equals(status)) {
                warningCount++;
            } else if ("DUPLICATE".equals(status)) {
                duplicateCount++;
            } else if ("VALID".equals(status)) {
                validCount++;
            }
        }

        // Cache parsed preview rows in fast in-memory Hash Map for immediate O(1) Proceed step
        String fHash = computeFileHash(fileBytes);
        if (!fHash.isEmpty()) {
            CEB_PREVIEW_ROWS_CACHE.put(fHash, rows);
        }
        if (filename != null && !filename.trim().isEmpty()) {
            CEB_PREVIEW_ROWS_CACHE.put(filename.trim(), rows);
        }
        if (sessionId != null) {
            CEB_PREVIEW_ROWS_CACHE.put(sessionId + "-CEB", rows);
            CEB_PREVIEW_ROWS_CACHE.put(String.valueOf(sessionId), rows);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("filename", filename);
        result.put("fileType", "CEB_ASSIST");
        result.put("totalRows", rows.size());
        result.put("validCount", validCount);
        result.put("warningCount", warningCount);
        result.put("duplicateCount", duplicateCount);
        result.put("errorCount", errorCount);
        result.put("rows", rows);
        return result;
    }

    @Transactional
    public Map<String, Object> approveCebAssist(byte[] fileBytes, String username, Long sessionId,
                                                 Map<String, Map<String, Object>> corrections) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));
        if ("PENDING_MASTER".equals(session.getStage())) {
            throw new IllegalStateException("Master Data must be approved first. Current stage: " + session.getStage());
        }

        List<Map<String, Object>> processedRows = new ArrayList<>();
        int skippedCount = 0;

        // FAST PATH VIA HASHING:
        // Check if pre-parsed rows from previewCebAssist are available in the in-memory cache
        List<Map<String, Object>> previewRows = null;
        if (sessionId != null) {
            previewRows = CEB_PREVIEW_ROWS_CACHE.get(sessionId + "-CEB");
            if (previewRows == null) previewRows = CEB_PREVIEW_ROWS_CACHE.get(String.valueOf(sessionId));
        }
        if (previewRows == null && fileBytes != null) {
            previewRows = CEB_PREVIEW_ROWS_CACHE.get(computeFileHash(fileBytes));
        }

        if (previewRows != null && !previewRows.isEmpty()) {
            for (Map<String, Object> origRow : previewRows) {
                String accountNo      = strVal(origRow.get("accountNo"));
                String customerName   = strVal(origRow.get("customerName"));
                String prevDate       = strVal(origRow.get("prevReadingDate"));
                String currDate       = strVal(origRow.get("currReadingDate"));

                String rowNumStr = String.valueOf(origRow.get("rowNum"));
                Map<String, Object> corr = null;
                if (corrections != null) {
                    if (corrections.containsKey(rowNumStr)) {
                        corr = corrections.get(rowNumStr);
                    } else if (accountNo != null && corrections.containsKey(accountNo.trim())) {
                        corr = corrections.get(accountNo.trim());
                    }
                }

                if (corr != null) {
                    if (corr.containsKey("accountNo"))        accountNo = (String) corr.get("accountNo");
                    if (corr.containsKey("customerName"))     customerName = (String) corr.get("customerName");
                    if (corr.containsKey("prevReadingDate"))  prevDate  = (String) corr.get("prevReadingDate");
                    if (corr.containsKey("currReadingDate"))  currDate  = (String) corr.get("currReadingDate");
                }

                if (accountNo == null || accountNo.trim().isEmpty() || !accountNo.trim().matches("\\d+") || accountNo.trim().length() != 10) {
                    skippedCount++;
                    continue;
                }
                accountNo = accountNo.trim();

                if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                    auditLogService.log("EXCEL_ROW_DELETED", String.format("CEB Assist Row %s (Account %s) excluded from batch during import.", rowNumStr, accountNo));
                    skippedCount++;
                    continue;
                }

                Map<String, Object> rowData = new LinkedHashMap<>();
                rowData.put("rowNum", origRow.get("rowNum"));
                rowData.put("accountNo", accountNo);
                rowData.put("customerName", customerName != null ? customerName : "");
                rowData.put("prevReadingDate", prevDate != null ? prevDate : "");
                rowData.put("currReadingDate", currDate != null ? currDate : "");

                processedRows.add(rowData);
            }
        } else {
            try (InputStream is = new ByteArrayInputStream(fileBytes);
                 Workbook workbook = WorkbookFactory.create(is)) {

                Sheet sheet = workbook.getSheetAt(0);
                int headerRowIdx = previewService.findHeaderRowIndex(sheet);
                Map<String, Integer> colMap = previewService.autoDetectColumns(sheet, headerRowIdx);

                boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
                int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
                int lastRow = sheet.getLastRowNum();

                for (int r = dataStart; r <= lastRow; r++) {
                    Row row = sheet.getRow(r);
                    if (row == null || isRowEmpty(row)) continue;

                    String accountNo      = strVal(row, colMap.get("accountno"));
                    String customerName   = colMap.containsKey("customername") && colMap.get("customername") != null ? strVal(row, colMap.get("customername")) : null;
                    String prevDate       = dateStr(row, colMap.get("prevreadingdate"));
                    String currDate       = dateStr(row, colMap.get("currreadingdate"));

                    String rowNumStr = String.valueOf(r + 1);
                    Map<String, Object> corr = null;
                    if (corrections != null) {
                        if (corrections.containsKey(rowNumStr)) {
                            corr = corrections.get(rowNumStr);
                        } else if (accountNo != null && corrections.containsKey(accountNo.trim())) {
                            corr = corrections.get(accountNo.trim());
                        }
                    }

                    if (corr != null) {
                        if (corr.containsKey("accountNo"))        accountNo = (String) corr.get("accountNo");
                        if (corr.containsKey("customerName"))     customerName = (String) corr.get("customerName");
                        if (corr.containsKey("prevReadingDate"))  prevDate  = (String) corr.get("prevReadingDate");
                        if (corr.containsKey("currReadingDate"))  currDate  = (String) corr.get("currReadingDate");
                    }

                    if (accountNo == null || accountNo.trim().isEmpty() || !accountNo.trim().matches("\\d+") || accountNo.trim().length() != 10) {
                        skippedCount++;
                        continue;
                    }
                    accountNo = accountNo.trim();

                    if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                        auditLogService.log("EXCEL_ROW_DELETED", String.format("CEB Assist Row %d (Account %s) excluded from batch during import.", r + 1, accountNo));
                        skippedCount++;
                        continue;
                    }

                    Map<String, Object> rowData = new LinkedHashMap<>();
                    rowData.put("rowNum", r + 1);
                    rowData.put("accountNo", accountNo);
                    rowData.put("customerName", customerName != null ? customerName : "");
                    rowData.put("prevReadingDate", prevDate != null ? prevDate : "");
                    rowData.put("currReadingDate", currDate != null ? currDate : "");

                    processedRows.add(rowData);
                }
            }
        }

        saveCebDataToStaging(sessionId, processedRows);

        session.setCebApproved(true);
        session.setCebAssistCount(processedRows.size());
        updateSessionStage(session);
        sessionRepository.save(session);

        if (session.allFilesApproved()) {
            generateMainDataset(sessionId);
        }

        auditLogService.log("CEB_ASSIST_APPROVED",
                String.format("CEB Assist approved by %s for session %d. Records cached: %d, Skipped: %d",
                        username, sessionId, processedRows.size(), skippedCount));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("stage", session.getStage());
        result.put("cebAssistCount", processedRows.size());
        result.put("allFilesApproved", session.allFilesApproved());
        result.put("message", String.format("CEB Assist data cached successfully. %d records cached.", processedRows.size()));
        return result;
    }

    // ════════════════════════════════════════════════════════════════════
    //  STEP 3 — NGEN
    // ════════════════════════════════════════════════════════════════════

    /**
     * NGEN-specific column aliases (logical field -> accepted header variants).
     * Aliases are compared after normalization (lowercase, punctuation/space stripped),
     * so "Retention Money", "Retn Money", "RETENTION_MONEY" all resolve to retentionMoney.
     * This is intentionally isolated from the shared PreviewService.FIELD_ALIASES so that
     * improving NGEN header detection does not affect any other import step.
     */
    private static final LinkedHashMap<String, List<String>> NGEN_COLUMN_ALIASES = new LinkedHashMap<>();
    static {
        NGEN_COLUMN_ALIASES.put("accountNo", Arrays.asList(
                "accountno", "accountnumber", "acctno", "accno", "account", "acc"));
        NGEN_COLUMN_ALIASES.put("ngenNetType", Arrays.asList(
                "nettype", "solartype", "systemtype", "ngennettype", "net", "type"));
        NGEN_COLUMN_ALIASES.put("kwhImport", Arrays.asList(
                "kwhimport", "importkwh", "kwhin", "imports", "import", "importunits", "importunit"));
        NGEN_COLUMN_ALIASES.put("kwhExport", Arrays.asList(
                "kwhexport", "exportkwh", "kwhout", "exports", "export", "exportunits", "exportunit"));
        NGEN_COLUMN_ALIASES.put("kwhSalesAmount", Arrays.asList(
                "kwhsalesamount", "salesamount", "kwhsales", "kwsales", "totalamount", "netamount", "billamount",
                "energypurchase", "energypurches", "amount", "total", "sales"));
        NGEN_COLUMN_ALIASES.put("kwhUnitSales", Arrays.asList(
                "kwhunitsales", "kwhunitssales", "kwhsalesunits", "unitsales", "salesunits", "netunits", "units", "exportunits"));
        NGEN_COLUMN_ALIASES.put("ngenUnitRate", Arrays.asList(
                "unitrate", "unitcost", "perunit", "tariff", "rate", "price", "unitrate/lkr", "unitratelkr",
                "unitcostlkr", "unitraters", "unitcostrs", "unitratekwh", "unitrateperkwh", "tariffrate",
                "sellingrate", "priceperunit", "unitprice", "rateperunit", "costperunit", "unit", "cost",
                "rates", "lkr/unit", "lkr/kwh", "unitrate(lkr)", "unitrate(rs)", "unitcost(lkr)"));
        NGEN_COLUMN_ALIASES.put("retentionMoney", Arrays.asList(
                "retentionmoney", "retnmoney", "retmoney", "retention", "retn"));
        NGEN_COLUMN_ALIASES.put("billSetOff", Arrays.asList(
                "billoutstandingsetoff", "billoutstdsetoff", "billoutsetoff", "billsetoff", "billoutstanding",
                "billoutstd", "outstandingsetoff", "setoff", "outstanding"));
        NGEN_COLUMN_ALIASES.put("paymentSettled", Arrays.asList(
                "paymentsettled", "paymentsettle", "paymentsettlement", "pmtsettled", "payment", "settled"));
        NGEN_COLUMN_ALIASES.put("outstandingBalance", Arrays.asList(
                "outstandingbalance", "outstandingbal", "outstbalance", "closingbalance", "outbalance",
                "obalance", "obal", "balance"));
    }

    /**
     * Detect NGEN columns using flexible header normalization + abbreviation aliases.
     * Normalization ignores case, spaces and punctuation ('.', '-', '_', etc.).
     * Pass 1 resolves exact normalized matches; Pass 2 falls back to substring matches
     * for any fields still unmapped. A column is never assigned to more than one field.
     */
    private Map<String, Integer> detectNgenColumns(Sheet sheet, int headerRowIdx) {
        Map<String, Integer> result = new HashMap<>();
        Row headerRow = sheet.getRow(headerRowIdx);
        if (headerRow == null) return result;

        boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum()
                && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
        int lastCellNum = headerRow.getLastCellNum();
        if (hasSubHeader) {
            Row subRow = sheet.getRow(headerRowIdx + 1);
            if (subRow != null && subRow.getLastCellNum() > lastCellNum) {
                lastCellNum = subRow.getLastCellNum();
            }
        }

        List<String> cleanHeaders = new ArrayList<>();
        for (int col = 0; col < lastCellNum; col++) {
            String raw = previewService.getColCleanHeader(sheet, headerRowIdx, hasSubHeader, col);
            cleanHeaders.add(raw != null ? raw.toLowerCase().replaceAll("[^a-z0-9]", "") : "");
        }

        Set<Integer> used = new HashSet<>();

        // Pass 1 — exact normalized match
        for (Map.Entry<String, List<String>> entry : NGEN_COLUMN_ALIASES.entrySet()) {
            for (String alias : entry.getValue()) {
                String a = alias.toLowerCase().replaceAll("[^a-z0-9]", "");
                if (a.isEmpty()) continue;
                for (int col = 0; col < cleanHeaders.size(); col++) {
                    if (used.contains(col)) continue;
                    if (cleanHeaders.get(col).equals(a)) {
                        result.put(entry.getKey(), col);
                        used.add(col);
                        break;
                    }
                }
                if (result.containsKey(entry.getKey())) break;
            }
        }

        // Pass 2 — substring fallback for still-unmapped fields (header must contain alias)
        for (Map.Entry<String, List<String>> entry : NGEN_COLUMN_ALIASES.entrySet()) {
            if (result.containsKey(entry.getKey())) continue;
            for (String alias : entry.getValue()) {
                String a = alias.toLowerCase().replaceAll("[^a-z0-9]", "");
                if (a.length() < 3) continue;
                for (int col = 0; col < cleanHeaders.size(); col++) {
                    if (used.contains(col)) continue;
                    String h = cleanHeaders.get(col);
                    if (!h.isEmpty() && h.contains(a)) {
                        result.put(entry.getKey(), col);
                        used.add(col);
                        break;
                    }
                }
                if (result.containsKey(entry.getKey())) break;
            }
        }

        return result;
    }

    public Map<String, Object> previewNgen(byte[] fileBytes, String filename, Long sessionId) throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();

        try (InputStream is = new ByteArrayInputStream(fileBytes);
             Workbook workbook = WorkbookFactory.create(is)) {

            Sheet sheet = workbook.getSheetAt(0);
            int headerRowIdx = previewService.findHeaderRowIndex(sheet);
            Map<String, Integer> ngenCols = detectNgenColumns(sheet, headerRowIdx);

            boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
            int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
            int lastRow = sheet.getLastRowNum();

            Map<String, Double> masterRateMap = new HashMap<>();
            if (sessionId != null) {
                List<Map<String, Object>> masterList = MASTER_DATA_CACHE.get(sessionId);
                if (masterList != null) {
                    for (Map<String, Object> mRow : masterList) {
                        String mAcc = (String) mRow.get("accountNo");
                        if (mAcc != null && !mAcc.trim().isEmpty()) {
                            Double mRate = parseDouble(mRow.get("unitRate"));
                            if (mRate != null && mRate > 0.0) {
                                masterRateMap.put(mAcc.trim(), mRate);
                            }
                        }
                    }
                }
            }
            Map<String, Double> dbCustomerRateCache = new HashMap<>();

            for (int r = dataStart; r <= lastRow; r++) {
                Row row = sheet.getRow(r);
                if (row == null || isRowEmpty(row)) continue;

                // Read values directly from the uploaded Excel file — no calculations.
                String accountNo          = strVal(row, ngenCols.get("accountNo"));
                String ngenNetType        = strVal(row, ngenCols.get("ngenNetType"));
                Double kwhImport          = numVal(row, ngenCols.get("kwhImport"));
                Double kwhExport          = numVal(row, ngenCols.get("kwhExport"));
                Double kwhUnitSales       = numVal(row, ngenCols.get("kwhUnitSales"));
                Double ngenUnitRate       = numVal(row, ngenCols.get("ngenUnitRate"));
                Double retentionMoney     = numVal(row, ngenCols.get("retentionMoney"));
                Double billSetOff         = numVal(row, ngenCols.get("billSetOff"));
                Double kwhSalesAmount     = numVal(row, ngenCols.get("kwhSalesAmount"));
                Double paymentSettled     = numVal(row, ngenCols.get("paymentSettled"));
                Double outstandingBalance = numVal(row, ngenCols.get("outstandingBalance"));

                String cleanAcc = accountNo != null ? accountNo.trim() : "";

                // Fallback: If kwhSalesAmount is missing or zero but kwhUnitSales holds the monetary amount
                if ((kwhSalesAmount == null || kwhSalesAmount == 0.0) && kwhUnitSales != null && kwhUnitSales > 0) {
                    if ((kwhExport != null && kwhUnitSales > kwhExport)
                            || (paymentSettled != null && Math.abs(kwhUnitSales - paymentSettled) <= 0.05)) {
                        kwhSalesAmount = kwhUnitSales;
                        kwhUnitSales = null;
                    }
                }

                // Fallback: If kwhUnitSales is missing, determine unit sales from export/import or salesAmount/unitRate
                if (kwhUnitSales == null) {
                    if (kwhExport != null && kwhImport != null && kwhExport > kwhImport) {
                        kwhUnitSales = kwhExport - kwhImport;
                    } else if (kwhExport != null && kwhExport > 0) {
                        kwhUnitSales = kwhExport;
                    } else if (kwhSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                        kwhUnitSales = Math.round((kwhSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                    }
                }

                // 1. Fallback: Calculate Unit Rate from Sales Amount / Unit Sales if missing or invalid
                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && kwhSalesAmount != null && kwhSalesAmount > 0 && kwhUnitSales != null && kwhUnitSales > 0) {
                    ngenUnitRate = Math.round((kwhSalesAmount / kwhUnitSales) * 100.0) / 100.0;
                }

                // 2. Fallback: Retrieve Unit Rate from Session Master Data Cache if missing or invalid (O(1) lookup)
                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && !cleanAcc.isEmpty()) {
                    ngenUnitRate = masterRateMap.get(cleanAcc);
                }

                // 3. Fallback: Retrieve Unit Rate from Master Data Customer Entity if missing or invalid (cached lookup)
                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && !cleanAcc.isEmpty()) {
                    ngenUnitRate = dbCustomerRateCache.computeIfAbsent(cleanAcc, acc -> {
                        try {
                            Optional<Customer> custOpt = customerRepository.findById(acc);
                            if (custOpt.isPresent() && custOpt.get().getUnitRate() != null && custOpt.get().getUnitRate() > 0) {
                                return custOpt.get().getUnitRate();
                            }
                        } catch (Exception ignored) {}
                        return null;
                    });
                }

                // 4. Fallback: Unassigned numeric column scan (scan row for plausible unit rate value between 5.0 and 150.0)
                if (ngenUnitRate == null || ngenUnitRate <= 0.0) {
                    for (int c = 0; c < row.getLastCellNum(); c++) {
                        if (ngenCols.values().contains(c)) continue;
                        Double candidate = numVal(row, c);
                        if (candidate != null && candidate >= 5.0 && candidate <= 150.0) {
                            ngenUnitRate = candidate;
                            break;
                        }
                    }
                }

                if (kwhUnitSales == null && kwhSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                    kwhUnitSales = Math.round((kwhSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                }
                if (kwhSalesAmount == null && kwhUnitSales != null && ngenUnitRate != null && ngenUnitRate > 0) {
                    kwhSalesAmount = Math.round(kwhUnitSales * ngenUnitRate * 100.0) / 100.0;
                }

                Map<String, Object> rowData = new LinkedHashMap<>();
                rowData.put("rowNum", r + 1);
                rowData.put("accountNo", cleanAcc);
                rowData.put("ngenNetType", ngenNetType != null ? ngenNetType : "");
                rowData.put("kwhImport", kwhImport);
                rowData.put("kwhExport", kwhExport);
                rowData.put("kwhUnitSales", kwhUnitSales);
                rowData.put("ngenUnitRate", ngenUnitRate);
                rowData.put("retentionMoney", retentionMoney);
                rowData.put("billSetOff", billSetOff);
                rowData.put("kwhSalesAmount", kwhSalesAmount);
                rowData.put("paymentSettled", paymentSettled);
                rowData.put("outstandingBalance", outstandingBalance);

                List<String> errors = new ArrayList<>();
                List<String> warnings = new ArrayList<>();

                if (cleanAcc.isEmpty()) {
                    errors.add("Account No is missing");
                } else if (!cleanAcc.matches("\\d+")) {
                    errors.add("Invalid Account Number: Only numeric values are allowed.");
                } else if (cleanAcc.length() != 10) {
                    errors.add("Account number must be a valid 10-digit numeric string");
                }

                if (ngenNetType == null || ngenNetType.trim().isEmpty()) {
                    errors.add("Net Type is missing");
                }
                if (kwhImport == null) errors.add("kWh Import is missing or invalid");
                if (kwhExport == null) errors.add("kWh Export is missing or invalid");
                if (ngenUnitRate == null || ngenUnitRate <= 0.0) errors.add("Unit Rate is missing or invalid");
                if (billSetOff == null) errors.add("Bill OutStd Set Off is missing or invalid");
                if (retentionMoney == null) errors.add("Retention Money is missing or invalid");
                if (billSetOff == null) errors.add("Bill OutStd Set Off is missing or invalid");
                if (retentionMoney == null) errors.add("Retention Money is missing or invalid");

                rowData.put("errors", errors);
                rowData.put("warnings", warnings);
                rowData.put("status", errors.isEmpty() ? "VALID" : "ERROR");
                rows.add(rowData);
            }
        }

        // Run duplicate detection
        detectDuplicates(rows, "NGEN");

        int errorCount = 0;
        int warningCount = 0;
        int duplicateCount = 0;
        int multiplePaymentCount = 0;
        int validCount = 0;
        for (Map<String, Object> r : rows) {
            String status = (String) r.get("status");
            if ("ERROR".equals(status)) {
                errorCount++;
            } else if ("WARNING".equals(status)) {
                warningCount++;
            } else if ("DUPLICATE".equals(status)) {
                duplicateCount++;
            } else if ("MULTIPLE_PAYMENT".equals(status)) {
                multiplePaymentCount++;
                validCount++;
            } else if ("VALID".equals(status)) {
                validCount++;
            }
        }

        // Cache parsed preview rows in fast in-memory Hash Map for immediate O(1) Proceed step
        String fHash = computeFileHash(fileBytes);
        if (!fHash.isEmpty()) {
            NGEN_PREVIEW_ROWS_CACHE.put(fHash, rows);
        }
        if (filename != null && !filename.trim().isEmpty()) {
            NGEN_PREVIEW_ROWS_CACHE.put(filename.trim(), rows);
        }
        if (sessionId != null) {
            NGEN_PREVIEW_ROWS_CACHE.put(sessionId + "-NGEN", rows);
            NGEN_PREVIEW_ROWS_CACHE.put(String.valueOf(sessionId), rows);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("filename", filename);
        result.put("fileType", "NGEN");
        result.put("totalRows", rows.size());
        result.put("validCount", validCount);
        result.put("warningCount", warningCount);
        result.put("duplicateCount", duplicateCount);
        result.put("multiplePaymentCount", multiplePaymentCount);
        result.put("errorCount", errorCount);
        result.put("rows", rows);
        return result;
    }

    @Transactional
    public Map<String, Object> approveNgen(byte[] fileBytes, String username, Long sessionId,
                                            Map<String, Map<String, Object>> corrections, boolean isAdmin) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));
        if ("PENDING_MASTER".equals(session.getStage())) {
            throw new IllegalStateException("Master Data must be approved first. Current stage: " + session.getStage());
        }

        List<Map<String, Object>> processedRows = new ArrayList<>();
        int skippedRowsCount = 0;

        // FAST PATH VIA HASHING:
        // Check if pre-parsed rows from previewNgen are available in the in-memory cache
        List<Map<String, Object>> previewRows = null;
        if (sessionId != null) {
            previewRows = NGEN_PREVIEW_ROWS_CACHE.get(sessionId + "-NGEN");
            if (previewRows == null) previewRows = NGEN_PREVIEW_ROWS_CACHE.get(String.valueOf(sessionId));
        }
        if (previewRows == null && fileBytes != null) {
            previewRows = NGEN_PREVIEW_ROWS_CACHE.get(computeFileHash(fileBytes));
        }

        if (previewRows != null && !previewRows.isEmpty()) {
            Map<String, Double> masterRateMap = new HashMap<>();
            if (sessionId != null) {
                List<Map<String, Object>> masterList = MASTER_DATA_CACHE.get(sessionId);
                if (masterList != null) {
                    for (Map<String, Object> mRow : masterList) {
                        String mAcc = (String) mRow.get("accountNo");
                        if (mAcc != null && !mAcc.trim().isEmpty()) {
                            Double mRate = parseDouble(mRow.get("unitRate"));
                            if (mRate != null && mRate > 0.0) {
                                masterRateMap.put(mAcc.trim(), mRate);
                            }
                        }
                    }
                }
            }

            for (Map<String, Object> origRow : previewRows) {
                String accountNo          = strVal(origRow.get("accountNo"));
                String ngenNetType        = strVal(origRow.get("ngenNetType"));
                Double kwhImport          = parseDouble(origRow.get("kwhImport"));
                Double kwhExport          = parseDouble(origRow.get("kwhExport"));
                Double kwhUnitSales       = parseDouble(origRow.get("kwhUnitSales"));
                if (kwhUnitSales == null) kwhUnitSales = parseDouble(origRow.get("kwhSales"));
                Double ngenUnitRate       = parseDouble(origRow.get("ngenUnitRate"));
                Double retentionMoney     = parseDouble(origRow.get("retentionMoney"));
                Double billSetOff         = parseDouble(origRow.get("billSetOff"));
                Double kwhSalesAmount     = parseDouble(origRow.get("kwhSalesAmount"));
                if (kwhSalesAmount == null) kwhSalesAmount = parseDouble(origRow.get("salesAmount"));
                Double paymentSettled     = parseDouble(origRow.get("paymentSettled"));
                Double outstandingBalance = parseDouble(origRow.get("outstandingBalance"));

                String rowNumStr = String.valueOf(origRow.get("rowNum"));
                Map<String, Object> corr = null;
                if (corrections != null) {
                    if (corrections.containsKey(rowNumStr)) {
                        corr = corrections.get(rowNumStr);
                    } else if (accountNo != null && corrections.containsKey(accountNo.trim())) {
                        corr = corrections.get(accountNo.trim());
                    }
                }

                if (corr != null) {
                    if (corr.containsKey("accountNo"))          accountNo          = (String) corr.get("accountNo");
                    if (corr.containsKey("kwhImport"))          kwhImport          = parseDouble(corr.get("kwhImport"));
                    if (corr.containsKey("kwhExport"))          kwhExport          = parseDouble(corr.get("kwhExport"));
                    if (corr.containsKey("kwhUnitSales"))       kwhUnitSales       = parseDouble(corr.get("kwhUnitSales"));
                    if (corr.containsKey("kwhSales"))           kwhUnitSales       = parseDouble(corr.get("kwhSales"));
                    if (corr.containsKey("ngenUnitRate"))       ngenUnitRate       = parseDouble(corr.get("ngenUnitRate"));
                    if (corr.containsKey("billSetOff"))         billSetOff         = parseDouble(corr.get("billSetOff"));
                    if (corr.containsKey("retentionMoney"))     retentionMoney     = parseDouble(corr.get("retentionMoney"));
                    if (corr.containsKey("paymentSettled"))     paymentSettled     = parseDouble(corr.get("paymentSettled"));
                    if (corr.containsKey("outstandingBalance")) outstandingBalance = parseDouble(corr.get("outstandingBalance"));
                    if (corr.containsKey("ngenNetType"))        ngenNetType        = (String) corr.get("ngenNetType");
                }

                if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                    auditLogService.log("EXCEL_ROW_DELETED", String.format("NGEN Row %s (Account %s) excluded from batch during import.", rowNumStr, accountNo));
                    skippedRowsCount++;
                    continue;
                }

                if (accountNo == null || accountNo.trim().isEmpty() || !accountNo.trim().matches("\\d+") || accountNo.trim().length() != 10) {
                    skippedRowsCount++;
                    continue;
                }
                accountNo = accountNo.trim();

                // If kwhSalesAmount is missing or zero but kwhUnitSales holds monetary value
                if ((kwhSalesAmount == null || kwhSalesAmount == 0.0) && kwhUnitSales != null && kwhUnitSales > 0) {
                    if ((kwhExport != null && kwhUnitSales > kwhExport)
                            || (paymentSettled != null && Math.abs(kwhUnitSales - paymentSettled) <= 0.05)) {
                        kwhSalesAmount = kwhUnitSales;
                        kwhUnitSales = null;
                    }
                }

                if (kwhUnitSales == null) {
                    if (kwhExport != null && kwhImport != null && kwhExport > kwhImport) {
                        kwhUnitSales = kwhExport - kwhImport;
                    } else if (kwhExport != null && kwhExport > 0) {
                        kwhUnitSales = kwhExport;
                    } else if (kwhSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                        kwhUnitSales = Math.round((kwhSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                    }
                }

                // Unit Rate fallbacks
                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && kwhSalesAmount != null && kwhSalesAmount > 0 && kwhUnitSales != null && kwhUnitSales > 0) {
                    ngenUnitRate = Math.round((kwhSalesAmount / kwhUnitSales) * 100.0) / 100.0;
                }
                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && !accountNo.isEmpty()) {
                    ngenUnitRate = masterRateMap.get(accountNo);
                }

                if (kwhUnitSales == null && kwhSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                    kwhUnitSales = Math.round((kwhSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                }
                if (kwhSalesAmount == null && kwhUnitSales != null && ngenUnitRate != null && ngenUnitRate > 0) {
                    kwhSalesAmount = Math.round(kwhUnitSales * ngenUnitRate * 100.0) / 100.0;
                }

                Map<String, Object> rowData = new LinkedHashMap<>();
                rowData.put("rowNum", origRow.get("rowNum"));
                rowData.put("accountNo", accountNo);
                rowData.put("kwhImport", kwhImport != null ? kwhImport : 0.0);
                rowData.put("kwhExport", kwhExport != null ? kwhExport : 0.0);
                rowData.put("kwhSales", kwhUnitSales != null ? kwhUnitSales : 0.0);
                rowData.put("ngenUnitRate", ngenUnitRate != null ? ngenUnitRate : 0.0);
                rowData.put("billSetOff", billSetOff != null ? billSetOff : 0.0);
                rowData.put("retentionMoney", retentionMoney != null ? retentionMoney : 0.0);
                rowData.put("salesAmount", kwhSalesAmount != null ? kwhSalesAmount : 0.0);
                rowData.put("paymentSettled", paymentSettled != null ? paymentSettled : 0.0);
                rowData.put("outstandingBalance", outstandingBalance != null ? outstandingBalance : 0.0);
                rowData.put("ngenNetType", ngenNetType != null ? ngenNetType : "");

                processedRows.add(rowData);
            }
        } else {
            try (InputStream is = new ByteArrayInputStream(fileBytes);
                 Workbook workbook = WorkbookFactory.create(is)) {

                Sheet sheet = workbook.getSheetAt(0);
                int headerRowIdx = previewService.findHeaderRowIndex(sheet);
                Map<String, Integer> ngenCols = detectNgenColumns(sheet, headerRowIdx);

                boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
                int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
                int lastRow = sheet.getLastRowNum();

                Map<String, Double> masterRateMap = new HashMap<>();
                if (sessionId != null) {
                    List<Map<String, Object>> masterList = MASTER_DATA_CACHE.get(sessionId);
                    if (masterList != null) {
                        for (Map<String, Object> mRow : masterList) {
                            String mAcc = (String) mRow.get("accountNo");
                            if (mAcc != null && !mAcc.trim().isEmpty()) {
                                Double mRate = parseDouble(mRow.get("unitRate"));
                                if (mRate != null && mRate > 0.0) {
                                    masterRateMap.put(mAcc.trim(), mRate);
                                }
                            }
                        }
                    }
                }
                Map<String, Double> dbCustomerRateCache = new HashMap<>();

                for (int r = dataStart; r <= lastRow; r++) {
                    Row row = sheet.getRow(r);
                    if (row == null || isRowEmpty(row)) continue;

                    // Read values directly from the uploaded Excel file — no calculations.
                    String accountNo          = strVal(row, ngenCols.get("accountNo"));
                    String ngenNetType        = strVal(row, ngenCols.get("ngenNetType"));
                    Double kwhImport          = numVal(row, ngenCols.get("kwhImport"));
                    Double kwhExport          = numVal(row, ngenCols.get("kwhExport"));
                    Double kwhUnitSales       = numVal(row, ngenCols.get("kwhUnitSales"));
                    Double ngenUnitRate       = numVal(row, ngenCols.get("ngenUnitRate"));
                    Double retentionMoney     = numVal(row, ngenCols.get("retentionMoney"));
                    Double billSetOff         = numVal(row, ngenCols.get("billSetOff"));
                    Double kwhSalesAmount     = numVal(row, ngenCols.get("kwhSalesAmount"));
                    Double paymentSettled     = numVal(row, ngenCols.get("paymentSettled"));
                    Double outstandingBalance = numVal(row, ngenCols.get("outstandingBalance"));

                    String rowNumStr = String.valueOf(r + 1);
                    Map<String, Object> corr = null;
                    if (corrections != null) {
                        if (corrections.containsKey(rowNumStr)) {
                            corr = corrections.get(rowNumStr);
                        } else if (accountNo != null && corrections.containsKey(accountNo.trim())) {
                            corr = corrections.get(accountNo.trim());
                        }
                    }

                    if (corr != null) {
                        if (corr.containsKey("accountNo"))          accountNo          = (String) corr.get("accountNo");
                        if (corr.containsKey("kwhImport"))          kwhImport          = parseDouble(corr.get("kwhImport"));
                        if (corr.containsKey("kwhExport"))          kwhExport          = parseDouble(corr.get("kwhExport"));
                        if (corr.containsKey("kwhUnitSales"))       kwhUnitSales       = parseDouble(corr.get("kwhUnitSales"));
                        if (corr.containsKey("ngenUnitRate"))       ngenUnitRate       = parseDouble(corr.get("ngenUnitRate"));
                        if (corr.containsKey("billSetOff"))         billSetOff         = parseDouble(corr.get("billSetOff"));
                        if (corr.containsKey("retentionMoney"))     retentionMoney     = parseDouble(corr.get("retentionMoney"));
                        if (corr.containsKey("paymentSettled"))     paymentSettled     = parseDouble(corr.get("paymentSettled"));
                        if (corr.containsKey("outstandingBalance")) outstandingBalance = parseDouble(corr.get("outstandingBalance"));
                        if (corr.containsKey("ngenNetType"))        ngenNetType        = (String) corr.get("ngenNetType");
                    }

                    if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                        auditLogService.log("EXCEL_ROW_DELETED", String.format("NGEN Row %d (Account %s) excluded from batch during import.", r + 1, accountNo));
                        skippedRowsCount++;
                        continue;
                    }

                    if (accountNo == null || accountNo.trim().isEmpty() || !accountNo.trim().matches("\\d+") || accountNo.trim().length() != 10) {
                        skippedRowsCount++;
                        continue;
                    }
                    accountNo = accountNo.trim();

                    // If kwhSalesAmount is missing or zero but kwhUnitSales holds monetary value
                    if ((kwhSalesAmount == null || kwhSalesAmount == 0.0) && kwhUnitSales != null && kwhUnitSales > 0) {
                        if ((kwhExport != null && kwhUnitSales > kwhExport)
                                || (paymentSettled != null && Math.abs(kwhUnitSales - paymentSettled) <= 0.05)) {
                            kwhSalesAmount = kwhUnitSales;
                            kwhUnitSales = null;
                        }
                    }

                    if (kwhUnitSales == null) {
                        if (kwhExport != null && kwhImport != null && kwhExport > kwhImport) {
                            kwhUnitSales = kwhExport - kwhImport;
                        } else if (kwhExport != null && kwhExport > 0) {
                            kwhUnitSales = kwhExport;
                        } else if (kwhSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                            kwhUnitSales = Math.round((kwhSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                        }
                    }

                    // 1. Fallback: Calculate Unit Rate from Sales Amount / Unit Sales if missing or invalid
                    if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && kwhSalesAmount != null && kwhSalesAmount > 0 && kwhUnitSales != null && kwhUnitSales > 0) {
                        ngenUnitRate = Math.round((kwhSalesAmount / kwhUnitSales) * 100.0) / 100.0;
                    }

                    // 2. Fallback: Retrieve Unit Rate from Session Master Data Cache if missing or invalid (O(1) lookup)
                    if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && !accountNo.isEmpty()) {
                        ngenUnitRate = masterRateMap.get(accountNo);
                    }

                    // 3. Fallback: Retrieve Unit Rate from Master Data Customer Entity if missing or invalid (cached lookup)
                    if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && !accountNo.isEmpty()) {
                        ngenUnitRate = dbCustomerRateCache.computeIfAbsent(accountNo, acc -> {
                            try {
                                Optional<Customer> custOpt = customerRepository.findById(acc);
                                if (custOpt.isPresent() && custOpt.get().getUnitRate() != null && custOpt.get().getUnitRate() > 0) {
                                    return custOpt.get().getUnitRate();
                                }
                            } catch (Exception ignored) {}
                            return null;
                        });
                    }

                    // 4. Fallback: Unassigned numeric column scan (scan row for plausible unit rate value between 5.0 and 150.0)
                    if (ngenUnitRate == null || ngenUnitRate <= 0.0) {
                        for (int c = 0; c < row.getLastCellNum(); c++) {
                            if (ngenCols.values().contains(c)) continue;
                            Double candidate = numVal(row, c);
                            if (candidate != null && candidate >= 5.0 && candidate <= 150.0) {
                                ngenUnitRate = candidate;
                                break;
                            }
                        }
                    }

                    if (kwhUnitSales == null && kwhSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                        kwhUnitSales = Math.round((kwhSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                    }
                    if (kwhSalesAmount == null && kwhUnitSales != null && ngenUnitRate != null && ngenUnitRate > 0) {
                        kwhSalesAmount = Math.round(kwhUnitSales * ngenUnitRate * 100.0) / 100.0;
                    }

                    // Store Excel values exactly as read. Field names preserved for Step 5 (Main Data Set).
                    Map<String, Object> rowData = new LinkedHashMap<>();
                    rowData.put("rowNum", r + 1);
                    rowData.put("accountNo", accountNo);
                    rowData.put("kwhImport", kwhImport != null ? kwhImport : 0.0);
                    rowData.put("kwhExport", kwhExport != null ? kwhExport : 0.0);
                    rowData.put("kwhSales", kwhUnitSales != null ? kwhUnitSales : 0.0);
                    rowData.put("ngenUnitRate", ngenUnitRate != null ? ngenUnitRate : 0.0);
                    rowData.put("billSetOff", billSetOff != null ? billSetOff : 0.0);
                    rowData.put("retentionMoney", retentionMoney != null ? retentionMoney : 0.0);
                    rowData.put("salesAmount", kwhSalesAmount != null ? kwhSalesAmount : 0.0);
                    rowData.put("paymentSettled", paymentSettled != null ? paymentSettled : 0.0);
                    rowData.put("outstandingBalance", outstandingBalance != null ? outstandingBalance : 0.0);
                    rowData.put("ngenNetType", ngenNetType != null ? ngenNetType : "");

                    processedRows.add(rowData);
                }
            }
        }

        saveNgenDataToStaging(sessionId, processedRows);

        session.setNgenApproved(true);
        session.setNgenCount(processedRows.size());
        updateSessionStage(session);
        sessionRepository.save(session);

        if (session.allFilesApproved()) {
            generateMainDataset(sessionId);
        }

        auditLogService.log("NGEN_APPROVED",
                String.format("NGEN approved by %s for session %d. Records cached: %d, Skipped: %d",
                        username, sessionId, processedRows.size(), skippedRowsCount));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("stage", session.getStage());
        result.put("ngenCount", processedRows.size());
        result.put("allFilesApproved", session.allFilesApproved());
        result.put("message", String.format("NGEN data cached successfully. %d records cached.", processedRows.size()));
        return result;
    }

    private int stageOfficerData(
            List<Map<String, Object>> masterStaged,
            byte[] fileBytes,
            Long sessionId,
            Long uploadId,
            Map<String, Map<String, Object>> corrections,
            String username
    ) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        int totalErrorRows = 0;

        // 1. Stage Customer Profiles
        for (Map<String, Object> stagedCust : masterStaged) {
            String accountNo = (String) stagedCust.get("accountNo");
            if (accountNo == null || accountNo.trim().isEmpty()) continue;
            accountNo = accountNo.trim();

            String rowNumStr = String.valueOf(stagedCust.get("rowNum"));
            Map<String, Object> corr = corrections != null ? corrections.get(rowNumStr) : null;
            if (corr == null && corrections != null) {
                corr = corrections.get(accountNo);
            }
            Map<String, Object> finalCustData = new LinkedHashMap<>(stagedCust);
            if (corr != null) {
                if (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted")))) {
                    int custRowNum = finalCustData.get("rowNum") != null ? Integer.parseInt(finalCustData.get("rowNum").toString()) : 0;
                    auditLogService.log("EXCEL_ROW_DELETED", String.format("Master Data Row %d (Account %s) excluded from batch during staging.", custRowNum, accountNo));
                    continue;
                }
                finalCustData.putAll(corr);
            }

            // unused: validateMasterDataRow(finalCustData);
            String custAccountNo = finalCustData.get("accountNo") != null ? finalCustData.get("accountNo").toString() : "";
            String custName = finalCustData.get("customerName") != null ? finalCustData.get("customerName").toString() : "";
            String custAddress = finalCustData.get("customerAddress") != null ? finalCustData.get("customerAddress").toString() : "";
            String custMobile = finalCustData.get("mobileNo") != null ? finalCustData.get("mobileNo").toString() : "";
            String custBankCode = finalCustData.get("bankCode") != null ? finalCustData.get("bankCode").toString() : "";
            String custBranchCode = finalCustData.get("branchCode") != null ? finalCustData.get("branchCode").toString() : "";
            String custBankAcctNo = finalCustData.get("bankAccountNo") != null ? finalCustData.get("bankAccountNo").toString() : "";
            String custAgreementDate = finalCustData.get("agreementDate") != null ? finalCustData.get("agreementDate").toString() : "";
            Double custPanelCapacity = finalCustData.get("panelCapacity") != null && !finalCustData.get("panelCapacity").toString().isEmpty()
                    ? ((Number) finalCustData.get("panelCapacity")).doubleValue() : null;
            String custSolarType = ExcelValidationService.normalizeSolarType(finalCustData.get("solarType") != null ? finalCustData.get("solarType").toString() : "");
            String custCostCode = finalCustData.get("costCode") != null ? finalCustData.get("costCode").toString() : "";
            String custTariffType = finalCustData.get("tariffType") != null ? finalCustData.get("tariffType").toString() : "";
            String custBillingMode = ExcelValidationService.deriveLCode(custSolarType, custTariffType);
            finalCustData.put("billingMode", custBillingMode);
            String custRefNo = finalCustData.get("refNo") != null ? finalCustData.get("refNo").toString() : "";
            Double custUnitRate = finalCustData.get("unitRate") != null && !finalCustData.get("unitRate").toString().isEmpty()
                    ? ((Number) finalCustData.get("unitRate")).doubleValue() : null;

            int custRowNum = finalCustData.get("rowNum") != null ? Integer.parseInt(finalCustData.get("rowNum").toString()) : 0;

            ExcelValidationService.RowValidationResult valResult =
                    excelValidationService.validateCustomerRow(
                            "MasterData", custRowNum, custAccountNo, custName, custAddress, custMobile,
                            custBankCode, custBranchCode, custBankAcctNo, custAgreementDate,
                            custPanelCapacity, custSolarType, custCostCode, custBillingMode,
                            custRefNo, custUnitRate, custTariffType);

            String valStatus = valResult.hasErrors() ? "ERROR" : valResult.hasWarnings() ? "WARNING" : "VALID";

            // Serialize structured error objects for frontend
            List<Map<String, Object>> structuredErrors = new ArrayList<>();
            for (com.ceb.billing.models.ExcelValidationError err : valResult.getValidationMessages()) {
                Map<String, Object> errMap = new LinkedHashMap<>();
                errMap.put("field", err.getField());
                errMap.put("errorMessage", err.getErrorMessage());
                errMap.put("warning", err.isWarning());
                structuredErrors.add(errMap);
            }

            BillingUploadStaging staging = new BillingUploadStaging(
                    uploadId,
                    mapper.writeValueAsString(finalCustData),
                    valStatus,
                    mapper.writeValueAsString(structuredErrors),
                    "CUSTOMER_PROFILE"
            );
            billingUploadStagingRepository.save(staging);
            if (corr != null) {
                try {
                    StagingChangeLog changeLog = new StagingChangeLog(
                            uploadId,
                            staging.getStagingId(),
                            "CUSTOMER_PROFILE",
                            "EDIT",
                            mapper.writeValueAsString(stagedCust),
                            mapper.writeValueAsString(finalCustData),
                            username
                    );
                    changeLog.setStatus("APPROVED");
                    stagingChangeLogRepository.save(changeLog);
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }
            if (valResult.hasErrors()) totalErrorRows++;
        }

        List<Map<String, Object>> cebStaged = loadCebDataFromStaging(sessionId);
        Map<String, Map<String, String>> cebData = new HashMap<>();
        for (Map<String, Object> c : cebStaged) {
            String acc = (String) c.get("accountNo");
            if (acc != null) {
                Map<String, String> cebRow = new HashMap<>();
                cebRow.put("prevReadingDate", c.get("prevReadingDate") != null ? c.get("prevReadingDate").toString() : null);
                cebRow.put("currReadingDate", c.get("currReadingDate") != null ? c.get("currReadingDate").toString() : null);
                cebRow.put("customerName", c.get("customerName") != null ? c.get("customerName").toString() : null);
                cebData.put(acc.trim(), cebRow);
            }
        }

        try (InputStream is = new ByteArrayInputStream(fileBytes);
             Workbook workbook = WorkbookFactory.create(is)) {

            Sheet sheet = workbook.getSheetAt(0);
            int headerRowIdx = previewService.findHeaderRowIndex(sheet);
            Map<String, Integer> colMap = previewService.autoDetectColumns(sheet, headerRowIdx);

            boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
            int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
            int lastRow = sheet.getLastRowNum();

            for (int r = dataStart; r <= lastRow; r++) {
                Row row = sheet.getRow(r);
                if (row == null || isRowEmpty(row)) continue;

                String accountNo    = strVal(row, colMap.get("accountno"));
                Double kwhImport    = numVal(row, colMap.get("imports"));
                Double kwhExport    = numVal(row, colMap.get("exports"));
                Double ngenUnitRate = numVal(row, colMap.get("unitcost"));
                Double billSetOff   = numVal(row, colMap.get("billsetoff"));

                String rowNumStr = String.valueOf(r + 1);
                Map<String, Object> corr = null;
                if (corrections != null) {
                    if (corrections.containsKey(rowNumStr)) {
                        corr = corrections.get(rowNumStr);
                    } else if (corrections.containsKey(accountNo)) {
                        corr = corrections.get(accountNo);
                    }
                }

                if (corr != null) {
                    if (corr.containsKey("accountNo"))    accountNo    = (String) corr.get("accountNo");
                    if (corr.containsKey("kwhImport")) {
                        kwhImport = parseDouble(corr.get("kwhImport"));
                    }
                    if (corr.containsKey("kwhExport")) {
                        kwhExport = parseDouble(corr.get("kwhExport"));
                    }
                    if (corr.containsKey("ngenUnitRate")) {
                        ngenUnitRate = parseDouble(corr.get("ngenUnitRate"));
                    }
                    if (corr.containsKey("billSetOff")) {
                        billSetOff = parseDouble(corr.get("billSetOff"));
                    }
                }

                if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                    auditLogService.log("EXCEL_ROW_DELETED", String.format("NGEN Row %d (Account %s) excluded from batch during staging.", r + 1, accountNo));
                    continue;
                }

                if (accountNo == null || accountNo.trim().isEmpty()) continue;
                accountNo = accountNo.trim();

                // Get master data profile info from cached master data list to build full json
                Map<String, Object> matchedMaster = null;
                for (Map<String, Object> m : masterStaged) {
                    if (accountNo.equals(m.get("accountNo"))) {
                        matchedMaster = m;
                        break;
                    }
                }

                String customerName = matchedMaster != null ? (String) matchedMaster.get("customerName") : "";
                String customerAddress = matchedMaster != null ? (String) matchedMaster.get("customerAddress") : "";
                String refNo = matchedMaster != null ? (String) matchedMaster.get("refNo") : "";
                String mobileNo = matchedMaster != null ? (String) matchedMaster.get("mobileNo") : "";
                Double panelCapacity = matchedMaster != null && matchedMaster.get("panelCapacity") != null ? ((Number) matchedMaster.get("panelCapacity")).doubleValue() : null;
                String agreementDate = matchedMaster != null ? (String) matchedMaster.get("agreementDate") : null;
                String bankCode = matchedMaster != null ? (String) matchedMaster.get("bankCode") : null;
                String branchCode = matchedMaster != null ? (String) matchedMaster.get("branchCode") : null;
                String bankAccountNo = matchedMaster != null ? (String) matchedMaster.get("bankAccountNo") : null;
                String solarType = matchedMaster != null ? (String) matchedMaster.get("solarType") : null;
                Double masterUnitRate = matchedMaster != null && matchedMaster.get("unitRate") != null ? ((Number) matchedMaster.get("unitRate")).doubleValue() : null;
                String tariffType = matchedMaster != null ? (String) matchedMaster.get("tariffType") : null;
                String billingMode = ExcelValidationService.deriveLCode(solarType, tariffType);

                double effectiveRate = masterUnitRate != null ? masterUnitRate : (ngenUnitRate != null ? ngenUnitRate : 0.0);
                double outstandingCharges = billSetOff != null ? billSetOff : 0.0;

                Map<String, String> cebRow = cebData.get(accountNo);
                String prevReadingDate = cebRow != null ? cebRow.get("prevReadingDate") : null;
                String currReadingDate = cebRow != null ? cebRow.get("currReadingDate") : null;

                String refNoStr = isNotBlank(refNo) ? refNo
                        : "REF-" + accountNo + "-" + (currReadingDate != null ? currReadingDate.replace("-", "") : "");

                // Comprehensive validation using ExcelValidationService
                String rawFromDate = prevReadingDate != null ? prevReadingDate : "";
                String rawToDate = currReadingDate != null ? currReadingDate : "";
                LocalDate parsedFromDate = prevReadingDate != null ? safeParseDate(prevReadingDate) : null;
                LocalDate parsedToDate = currReadingDate != null ? safeParseDate(currReadingDate) : null;
                String rawImports = kwhImport != null ? kwhImport.toString() : "";
                String rawExports = kwhExport != null ? kwhExport.toString() : "";
                String rawUnitCost = effectiveRate > 0 ? String.valueOf(effectiveRate) : "";
                Double unitCostVal = effectiveRate > 0 ? effectiveRate : null;

                ExcelValidationService.RowValidationResult valResult =
                        excelValidationService.validateRow(
                                "NGEN", r + 1, "BILLING", accountNo, customerName,
                                rawFromDate, parsedFromDate, rawToDate, parsedToDate,
                                rawImports, kwhImport, rawExports, kwhExport,
                                rawUnitCost, unitCostVal,
                                bankCode != null ? bankCode : "",
                                customerAddress != null ? customerAddress : "",
                                mobileNo != null ? mobileNo : "",
                                bankAccountNo != null ? bankAccountNo : "",
                                branchCode != null ? branchCode : "",
                                billingMode != null ? billingMode : "",
                                agreementDate != null ? agreementDate : "",
                                panelCapacity,
                                solarType != null ? solarType : "",
                                tariffType != null ? tariffType : "",
                                new HashSet<String>()
                        );

                // Validation 1: Account No Match
                if (matchedMaster == null) {
                    valResult.addError(new com.ceb.billing.models.ExcelValidationError(
                            "NGEN", r + 1, "Account No",
                            "Account No not found in Master Data", false));
                } else {
                    // Validation 2: Net Type Match
                    String ngenNetType = colMap.get("solartype") != null ? strVal(row, colMap.get("solartype")) : null;
                    if (solarType != null && ngenNetType != null && !ngenNetType.trim().isEmpty()) {
                        String normMasterType = ExcelValidationService.normalizeSolarType(solarType);
                        String normNgenType = ExcelValidationService.normalizeSolarType(ngenNetType);
                        if (normMasterType != null && normNgenType != null && !normMasterType.equals(normNgenType)) {
                            valResult.addError(new com.ceb.billing.models.ExcelValidationError(
                                    "NGEN", r + 1, "Net Type",
                                    String.format("Net Type Mismatch: NGEN='%s', Master Data='%s'", ngenNetType, solarType), false));
                        }
                    }

                    // Validation 3: Unit Rate Match
                    if (ngenUnitRate != null && masterUnitRate != null && Math.abs(ngenUnitRate - masterUnitRate) > 0.001) {
                        valResult.addWarning(new com.ceb.billing.models.ExcelValidationError(
                                "NGEN", r + 1, "Unit Rate",
                                String.format("Unit Rate mismatch: NGEN=%.2f, Master Data=%.2f. Using Master Data rate.", ngenUnitRate, masterUnitRate), true));
                    }
                }

                // Proceed to Calculation Phase only if no errors
                Double kwhSales = null;
                Double salesAmount = null;
                Double paymentSettled = null;

                if (!valResult.hasErrors()) {
                    kwhSales = (kwhExport != null ? kwhExport : 0.0) - (kwhImport != null ? kwhImport : 0.0);
                    salesAmount = kwhSales * effectiveRate;
                    paymentSettled = salesAmount - outstandingCharges;

                    salesAmount = Math.round(salesAmount * 100.0) / 100.0;
                    paymentSettled = Math.round(paymentSettled * 100.0) / 100.0;
                }

                Map<String, Object> rawJson = new LinkedHashMap<>();
                rawJson.put("accountNo", accountNo);
                rawJson.put("customerName", customerName);
                rawJson.put("customerAddress", customerAddress);
                rawJson.put("refNo", refNoStr);
                rawJson.put("mobileNo", mobileNo);
                rawJson.put("panelCapacity", panelCapacity);
                rawJson.put("agreementDate", agreementDate);
                rawJson.put("bankCode", bankCode);
                rawJson.put("branchCode", branchCode);
                rawJson.put("bankAccountNo", bankAccountNo);
                rawJson.put("solarType", solarType);
                rawJson.put("unitCost", effectiveRate);
                rawJson.put("tariffType", tariffType);
                rawJson.put("billingMode", billingMode);

                rawJson.put("fromDate", prevReadingDate);
                rawJson.put("toDate", currReadingDate);
                rawJson.put("importUnits", kwhImport);
                rawJson.put("exportUnits", kwhExport);
                rawJson.put("netUnit", kwhSales);
                rawJson.put("totalAmount", salesAmount);
                rawJson.put("billSetOff", outstandingCharges);
                rawJson.put("payment", paymentSettled);
                rawJson.put("paymentSettled", paymentSettled);

                String valStatus = valResult.hasDuplicate() ? "DUPLICATE"
                        : valResult.hasErrors() ? "ERROR"
                        : valResult.hasWarnings() ? "WARNING" : "VALID";

                // Serialize structured error objects for frontend
                List<Map<String, Object>> structuredErrors = new ArrayList<>();
                for (com.ceb.billing.models.ExcelValidationError err : valResult.getValidationMessages()) {
                    Map<String, Object> errMap = new LinkedHashMap<>();
                    errMap.put("field", err.getField());
                    errMap.put("errorMessage", err.getErrorMessage());
                    errMap.put("warning", err.isWarning());
                    structuredErrors.add(errMap);
                }

                BillingUploadStaging staging = new BillingUploadStaging(
                        uploadId,
                        mapper.writeValueAsString(rawJson),
                        valStatus,
                        mapper.writeValueAsString(structuredErrors),
                        "BILLING"
                );
                billingUploadStagingRepository.save(staging);
                if (valResult.hasErrors() || valResult.hasDuplicate()) totalErrorRows++;
            }
        }
        return totalErrorRows;
    }

    // ════════════════════════════════════════════════════════════════════
    //  SESSION MANAGEMENT
    // ════════════════════════════════════════════════════════════════════

    public Map<String, Object> getActiveSession(String username) {
        Optional<ImportSession> opt = sessionRepository
                .findTopByCreatedByAndStageNotOrderByCreatedAtDesc(username, "COMPLETED");
        if (opt.isEmpty()) {
            return Map.of("hasActiveSession", false);
        }
        ImportSession session = opt.get();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("hasActiveSession", true);
        result.put("sessionId", session.getId());
        result.put("stage", session.getStage());
        result.put("masterCustomerCount", session.getMasterCustomerCount());
        result.put("cebAssistCount", session.getCebAssistCount());
        result.put("ngenCount", session.getNgenCount());
        result.put("npayCount", session.getNpayCount());
        result.put("mainDatasetApproved", session.getMainDatasetApproved());
        result.put("masterComparisonApproved", session.getMasterComparisonApproved());
        result.put("billingMonth", session.getBillingMonth());
        result.put("division", session.getDivision());
        result.put("createdAt", session.getCreatedAt());
        return result;
    }

    public void discardSession(Long sessionId, String username) {
        sessionRepository.findById(sessionId.longValue()).ifPresent(session -> {
            if (session.getCreatedBy().equals(username)) {
                session.setStage("COMPLETED");
                sessionRepository.save(session);
                cleanupCebStaging(sessionId);
            }
        });
    }

    // ════════════════════════════════════════════════════════════════════
    //  PRIVATE HELPERS
    // ════════════════════════════════════════════════════════════════════

    private ImportSession findOrCreateSession(String username) {
        List<ImportSession> existing = sessionRepository.findByCreatedByAndStageNot(username, "COMPLETED");
        existing.forEach(s -> {
            s.setStage("COMPLETED");
            sessionRepository.save(s);
        });

        ImportSession session = new ImportSession();
        session.setCreatedBy(username);
        session.setStage("PENDING_MASTER");
        session.setSessionKey(username + "_" + System.currentTimeMillis());
        return sessionRepository.save(session);
    }

    private static final Map<Long, List<Map<String, Object>>> CEB_DATA_CACHE = new HashMap<>();
    private static final Map<Long, List<Map<String, Object>>> MASTER_DATA_CACHE = new HashMap<>();

    private void saveCebDataToStaging(Long sessionId, List<Map<String, Object>> data) {
        CEB_DATA_CACHE.put(sessionId, data);
    }

    private List<Map<String, Object>> loadCebDataFromStaging(Long sessionId) {
        return CEB_DATA_CACHE.getOrDefault(sessionId, new ArrayList<>());
    }

    private void cleanupCebStaging(Long sessionId) {
        CEB_DATA_CACHE.remove(sessionId);
        if (sessionId != null) {
            CEB_PREVIEW_ROWS_CACHE.remove(sessionId + "-CEB");
            CEB_PREVIEW_ROWS_CACHE.remove(String.valueOf(sessionId));
        }
    }

    private void saveMasterDataToStaging(Long sessionId, List<Map<String, Object>> data) {
        MASTER_DATA_CACHE.put(sessionId, data);
    }

    private List<Map<String, Object>> loadMasterDataFromStaging(Long sessionId) {
        return MASTER_DATA_CACHE.getOrDefault(sessionId, new ArrayList<>());
    }

    private void cleanupMasterStaging(Long sessionId) {
        MASTER_DATA_CACHE.remove(sessionId);
    }

    private static final Map<Long, List<Map<String, Object>>> NGEN_DATA_CACHE = new HashMap<>();

    private void saveNgenDataToStaging(Long sessionId, List<Map<String, Object>> data) {
        NGEN_DATA_CACHE.put(sessionId, data);
    }

    private List<Map<String, Object>> loadNgenDataFromStaging(Long sessionId) {
        return NGEN_DATA_CACHE.getOrDefault(sessionId, new ArrayList<>());
    }

    private void cleanupNgenStaging(Long sessionId) {
        NGEN_DATA_CACHE.remove(sessionId);
        if (sessionId != null) {
            NGEN_PREVIEW_ROWS_CACHE.remove(sessionId + "-NGEN");
            NGEN_PREVIEW_ROWS_CACHE.remove(String.valueOf(sessionId));
        }
    }

    private static final Map<Long, List<Map<String, Object>>> NPAY_DATA_CACHE = new HashMap<>();

    private void saveNpayDataToStaging(Long sessionId, List<Map<String, Object>> data) {
        NPAY_DATA_CACHE.put(sessionId, data);
    }

    private List<Map<String, Object>> loadNpayDataFromStaging(Long sessionId) {
        return NPAY_DATA_CACHE.getOrDefault(sessionId, new ArrayList<>());
    }

    private void cleanupNpayStaging(Long sessionId) {
        NPAY_DATA_CACHE.remove(sessionId);
        if (sessionId != null) {
            NPAY_PREVIEW_ROWS_CACHE.remove(sessionId + "-NPAY");
            NPAY_PREVIEW_ROWS_CACHE.remove(String.valueOf(sessionId));
        }
    }

    private static final Map<Long, List<Map<String, Object>>> MAIN_DATA_CACHE = new HashMap<>();

    // Holds display/review-only duplicate source records (extra NGEN/NPAY occurrences beyond the
    // merged primary). Kept separate so Step 6 and the final import continue to see only the
    // merged primary rows in MAIN_DATA_CACHE — duplicates are never imported automatically.
    private static final Map<Long, List<Map<String, Object>>> MAIN_DUP_CACHE = new HashMap<>();

    // Holds incomplete merged records (an Account No present in only some of CEB/NGEN/NPAY). These
    // are auto-removed from the Main Dataset and collected here for review only — Step 6 and the
    // final import continue to see only the complete merged rows in MAIN_DATA_CACHE.
    private static final Map<Long, List<Map<String, Object>>> MAIN_REJECTED_CACHE = new HashMap<>();

    // Per-session set of Account Numbers whose Master-vs-NPAY name mismatch has been reviewer-approved
    // (confirmed to refer to the same customer). Approved accounts are treated as a name MATCH and are
    // never re-flagged as a name mismatch on subsequent Step 6 comparisons — the underlying name
    // comparison logic is left unchanged.
    private static final Map<Long, Set<String>> NAME_APPROVED_CACHE = new HashMap<>();

    // Per-session map of Account No → the reviewer-approved Unit Rate signature ("master|main").
    // A Master-vs-Main Unit Rate mismatch whose current signature matches the approved one is
    // treated as a match and never re-flagged; if either Unit Rate value changes the signature no
    // longer matches, so the record is re-flagged for review. The comparison logic is unchanged.
    private static final Map<Long, Map<String, String>> UNIT_RATE_APPROVED_CACHE = new HashMap<>();

    // Per-session map of Account No → the reviewer-approved Net Type signature ("normMaster|normMain",
    // using the normalized Net Type values). A Master-vs-Main Net Type mismatch whose current
    // normalized signature matches the approved one is treated as a match and never re-flagged; if
    // either Net Type value changes such that the normalized signature differs, the record is
    // re-flagged for review. The normalization / comparison logic itself is unchanged.
    private static final Map<Long, Map<String, String>> NET_TYPE_APPROVED_CACHE = new HashMap<>();


    private final Set<String> cachedValidCostCodes = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private final Set<String> cachedValidNetTypes = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private final Set<String> cachedValidExpCodes = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private volatile long lastRefDataLoadTime = 0L;
    private static final long REF_DATA_TTL_MS = 60_000L; // 1 minute

    private void ensureReferenceDataLoaded() {
        long now = System.currentTimeMillis();
        if (now - lastRefDataLoadTime > REF_DATA_TTL_MS || cachedValidCostCodes.isEmpty()) {
            synchronized (this) {
                if (now - lastRefDataLoadTime > REF_DATA_TTL_MS || cachedValidCostCodes.isEmpty()) {
                    cachedValidCostCodes.clear();
                    if (costCodeRepository != null) {
                        costCodeRepository.findAll().forEach(c -> {
                            if (c.getCostCode() != null) cachedValidCostCodes.add(c.getCostCode().trim().toUpperCase());
                        });
                    }

                    cachedValidNetTypes.clear();
                    if (netTypeRepository != null) {
                        netTypeRepository.findAll().forEach(n -> {
                            if (n.getName() != null) cachedValidNetTypes.add(n.getName().trim().toUpperCase());
                        });
                    }

                    cachedValidExpCodes.clear();
                    if (expenseCodeRepository != null) {
                        expenseCodeRepository.findAll().forEach(e -> {
                            if (e.getExpCode() != null) cachedValidExpCodes.add(e.getExpCode().trim().toUpperCase());
                        });
                    }

                    lastRefDataLoadTime = now;
                }
            }
        }
    }

    private List<String> validateMasterDataRow(Map<String, Object> row) {
        ensureReferenceDataLoaded();
        List<String> errors = new ArrayList<>();
        
        String accountNo = row.get("accountNo") != null ? row.get("accountNo").toString() : null;
        if (accountNo == null || accountNo.trim().isEmpty()) {
            errors.add("Account No is missing");
        } else if (!accountNo.trim().matches("\\d+")) {
            errors.add("Invalid Account Number: Only numeric values are allowed.");
        } else if (accountNo.trim().length() != 10) {
            errors.add("Account No must be a 10-digit numeric value");
        }
        
        if (isBlank((String) row.get("customerName"))) {
            errors.add("Customer Name is missing");
        }
        
        if (isBlank((String) row.get("customerAddress"))) {
            errors.add("Address is missing");
        }
        
        if (isBlank((String) row.get("refNo"))) {
            errors.add("Ref. No. is missing");
        }
        
        String costCode = row.get("costCode") != null ? row.get("costCode").toString() : null;
        if (costCode == null || costCode.trim().isEmpty()) {
            errors.add("Cost Code is missing");
        } else {
            boolean ccExists = cachedValidCostCodes.contains(costCode.trim().toUpperCase());
            if (!ccExists) {
                errors.add("Unrecognized cost code: '" + costCode + "'");
            }
        }
        
        String mobileNoStr = (String) row.get("mobileNo");
        if (isBlank(mobileNoStr)) {
            errors.add("Mobile Number is missing");
        } else {
            String trimmedMob = mobileNoStr.trim();
            if (!trimmedMob.matches("\\d+")) {
                errors.add("Mobile Number must contain digits only");
            } else if (trimmedMob.startsWith("0")) {
                if (trimmedMob.length() != 10) {
                    errors.add("Mobile Number starting with 0 must be exactly 10 digits");
                }
            } else {
                if (trimmedMob.length() != 9) {
                    errors.add("Mobile Number without leading 0 must be exactly 9 digits");
                } else {
                    row.put("mobileNo", "0" + trimmedMob);
                }
            }
        }
        
        Object panelCapacity = row.get("panelCapacity");
        if (panelCapacity == null || panelCapacity.toString().trim().isEmpty()) {
            errors.add("PANEL CAPACITY is missing");
        }
        
        if (isBlank((String) row.get("agreementDate"))) {
            errors.add("AGREEMENT DATE is missing");
        }
        
        if (isBlank((String) row.get("bankCode"))) {
            errors.add("Bank Code is missing");
        }
        
        if (isBlank((String) row.get("branchCode"))) {
            errors.add("Branch Code is missing");
        }
        
        if (isBlank((String) row.get("bankAccountNo"))) {
            errors.add("Bank Account No is missing");
        }
        
        String solarType = (String) row.get("solarType");
        if (isBlank(solarType)) {
            errors.add("TYPE (Solar Type) is missing");
        } else {
            String normalized = ExcelValidationService.normalizeSolarType(solarType);
            boolean ntExists = normalized != null && cachedValidNetTypes.contains(normalized.toUpperCase());
            if (!ntExists) {
                errors.add("Unrecognized net type/solar type: '" + solarType + "'");
            }
        }
        
        Object unitRate = row.get("unitRate");
        if (unitRate == null || unitRate.toString().trim().isEmpty()) {
            errors.add("UNIT RATE is missing");
        }
        
        if (isBlank((String) row.get("tariffType"))) {
            errors.add("FIX/VARIABLE is missing");
        }
        
        String tariffType = (String) row.get("tariffType");
        String expectedLCode = ExcelValidationService.deriveLCode(solarType, tariffType);
        row.put("billingMode", expectedLCode);

        if (isBlank(expectedLCode)) {
            errors.add("L-Code cannot be generated for the given Type and Fix/Variable combination");
        } else {
            boolean ecExists = cachedValidExpCodes.contains(expectedLCode.toUpperCase());
            if (!ecExists) {
                errors.add("L-Code '" + expectedLCode + "' does not exist in the database");
            }
        }
        
        return errors;
    }

    private String getStep1ColumnDisplayName(String colKey) {
        if (colKey == null) return "";
        switch (colKey.toLowerCase()) {
            case "accountno": return "Account No";
            case "customername": return "Customer Name";
            case "customeraddress": return "Address";
            case "mobileno": return "Mobile Number";
            case "panelcapacity": return "Panel Capacity";
            case "agreementdate": return "Agreement Date";
            case "bankcode": return "Bank Code";
            case "bankaccountno": return "Bank Account No";
            case "solartype": return "Solar Type";
            case "unitcost": return "Unit Rate";
            case "tarifftype": return "Tariff Type (Fix/Variable)";
            default: return colKey;
        }
    }

    private String strVal(Object val) {
        if (val == null) return "";
        if (val instanceof Map) {
            Object inner = ((Map<?, ?>) val).get("value");
            return inner != null ? String.valueOf(inner) : "";
        }
        return String.valueOf(val);
    }

    private String strVal(Row row, Integer colIdx) {
        if (colIdx == null) return null;
        Cell cell = row.getCell(colIdx);
        return cellStr(cell);
    }

    private Double numVal(Row row, Integer colIdx) {
        if (colIdx == null) return null;
        Cell cell = row.getCell(colIdx);
        if (cell == null) return null;
        if (cell.getCellType() == CellType.NUMERIC) return cell.getNumericCellValue();
        String str = cellStr(cell);
        if (str == null || str.trim().isEmpty()) return null;
        try { return Double.parseDouble(str.trim().replace(",", "")); } catch (Exception e) { return null; }
    }

    private String dateStr(Row row, Integer colIdx) {
        if (colIdx == null) return null;
        Cell cell = row.getCell(colIdx);
        if (cell == null) return null;
        if (cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
            LocalDate ld = cell.getDateCellValue().toInstant().atZone(ZoneId.systemDefault()).toLocalDate();
            return ld.toString();
        }
        String str = cellStr(cell);
        if (str == null || str.trim().isEmpty()) return null;
        String trimmed = str.trim();
        return DATE_PARSE_CACHE.computeIfAbsent(trimmed, this::fastParseDate);
    }

    private String fastParseDate(String str) {
        for (DateTimeFormatter dtf : STATIC_DATE_FORMATTERS) {
            try {
                return LocalDate.parse(str, dtf).toString();
            } catch (Exception ignored) {}
        }
        return str;
    }

    private String cellStr(Cell cell) {
        if (cell == null) return null;
        switch (cell.getCellType()) {
            case STRING: return cell.getStringCellValue().trim();
            case NUMERIC:
                if (DateUtil.isCellDateFormatted(cell)) {
                    return cell.getDateCellValue().toInstant().atZone(ZoneId.systemDefault()).toLocalDate().toString();
                }
                double d = cell.getNumericCellValue();
                return d == (long) d ? String.valueOf((long) d) : String.valueOf(d);
            case BOOLEAN: return String.valueOf(cell.getBooleanCellValue());
            case FORMULA:
                try { return cell.getStringCellValue().trim(); }
                catch (Exception e) {
                    try { double fv = cell.getNumericCellValue(); return fv == (long) fv ? String.valueOf((long) fv) : String.valueOf(fv); }
                    catch (Exception ex) { return ""; }
                }
            default: return null;
        }
    }

    private boolean isRowEmpty(Row row) {
        if (row == null) return true;
        short first = row.getFirstCellNum();
        short last = row.getLastCellNum();
        if (first < 0 || last <= 0) return true;
        for (int c = first; c < last; c++) {
            Cell cell = row.getCell(c);
            if (cell != null && cell.getCellType() != CellType.BLANK) {
                switch (cell.getCellType()) {
                    case STRING:
                        String s = cell.getStringCellValue();
                        if (s != null && !s.trim().isEmpty()) return false;
                        break;
                    case NUMERIC:
                    case BOOLEAN:
                    case FORMULA:
                        return false;
                    default:
                        break;
                }
            }
        }
        return true;
    }

    private void detectDuplicates(List<Map<String, Object>> rows, String stepName) {
        if ("NGEN".equalsIgnoreCase(stepName) || "NPAY".equalsIgnoreCase(stepName)) {
            detectDuplicatesPaymentStep(rows, stepName);
            return;
        }

        Map<String, List<Map<String, Object>>> groups = new LinkedHashMap<>(rows.size());
        for (Map<String, Object> row : rows) {
            String acc = (String) row.get("accountNo");
            if (acc != null && !acc.trim().isEmpty() && acc.trim().matches("\\d+") && acc.trim().length() == 10) {
                String cleanAcc = acc.trim();
                // Duplicate detection rule: Account Number alone is NEVER used as a transaction duplicate identifier.
                // A payment is only a candidate duplicate when it represents the exact SAME transaction / payment obligation.
                String dupKey;
                if ("Master Data".equalsIgnoreCase(stepName)) {
                    dupKey = cleanAcc;
                } else {
                    String period = strVal(row.get("billingPeriod"));
                    if (period.isEmpty()) period = strVal(row.get("billingMonth"));
                    if (period.isEmpty()) period = strVal(row.get("currReadingDate"));
                    if (period.isEmpty()) period = strVal(row.get("fromDate"));
                    String ref = strVal(row.get("refNo"));
                    if (!period.isEmpty()) {
                        dupKey = cleanAcc + "::" + period.toLowerCase().trim();
                    } else if (!ref.isEmpty()) {
                        dupKey = cleanAcc + "::ref=" + ref.toLowerCase().trim();
                    } else {
                        // Include financial amount fingerprint so distinct obligations under same customer are preserved
                        Double amt = numOrNull(row, "payment");
                        if (amt == null) amt = numOrNull(row, "paymentSettled");
                        if (amt == null) amt = numOrNull(row, "energyPurchase");
                        if (amt == null) amt = numOrNull(row, "salesAmount");
                        dupKey = cleanAcc + (amt != null ? "::amt=" + amt : "::row=" + row.get("rowNum"));
                    }
                }
                groups.computeIfAbsent(dupKey, k -> new ArrayList<>(2)).add(row);
            }
        }

        for (Map.Entry<String, List<Map<String, Object>>> entry : groups.entrySet()) {
            List<Map<String, Object>> group = entry.getValue();
            if (group.size() > 1) {
                int firstRowNum = (Integer) group.get(0).get("rowNum");
                for (int i = 0; i < group.size(); i++) {
                    Map<String, Object> r = group.get(i);
                    r.put("status", "DUPLICATE");
                    r.put("isOriginalDuplicate", i == 0);
                    r.put("originalRowNum", firstRowNum);
                    r.put("duplicateReason", "Duplicate payment obligation found in " + stepName + " file (Row #" + firstRowNum + ")");
                }
            }
        }
    }

    private void detectDuplicatesPaymentStep(List<Map<String, Object>> rows, String stepName) {
        Map<String, List<Map<String, Object>>> accGroups = new LinkedHashMap<>();
        for (Map<String, Object> row : rows) {
            String acc = (String) row.get("accountNo");
            if (acc != null && !acc.trim().isEmpty() && acc.trim().matches("\\d+") && acc.trim().length() == 10) {
                accGroups.computeIfAbsent(acc.trim(), k -> new ArrayList<>()).add(row);
            }
        }

        for (Map.Entry<String, List<Map<String, Object>>> entry : accGroups.entrySet()) {
            List<Map<String, Object>> accRows = entry.getValue();
            if (accRows.size() <= 1) {
                continue;
            }

            // Cluster rows by identical payment/transaction details
            List<List<Map<String, Object>>> clusters = new ArrayList<>();
            for (Map<String, Object> row : accRows) {
                boolean found = false;
                for (List<Map<String, Object>> cluster : clusters) {
                    if (isSamePaymentTransaction(cluster.get(0), row, stepName)) {
                        cluster.add(row);
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    List<Map<String, Object>> newCluster = new ArrayList<>();
                    newCluster.add(row);
                    clusters.add(newCluster);
                }
            }

            // Genuinely identical payment records (cluster.size() > 1): mark as DUPLICATE ("Duplicate Record")
            for (List<Map<String, Object>> cluster : clusters) {
                if (cluster.size() > 1) {
                    int firstRowNum = (Integer) cluster.get(0).get("rowNum");
                    for (int i = 0; i < cluster.size(); i++) {
                        Map<String, Object> r = cluster.get(i);
                        r.put("status", "DUPLICATE");
                        r.put("isOriginalDuplicate", i == 0);
                        r.put("originalRowNum", firstRowNum);
                        r.put("duplicateReason", "Duplicate Record: identical payment transaction repeated in " + stepName + " file (Row #" + firstRowNum + ")");
                    }
                }
            }

            // Distinct payment obligations under the same account: mark as MULTIPLE_PAYMENT ("Multiple Payment")
            for (List<Map<String, Object>> cluster : clusters) {
                if (cluster.size() == 1) {
                    Map<String, Object> r = cluster.get(0);
                    StringBuilder otherRowsStr = new StringBuilder();
                    for (Map<String, Object> other : accRows) {
                        if (other != r) {
                            if (otherRowsStr.length() > 0) otherRowsStr.append(", ");
                            otherRowsStr.append("Row #").append(other.get("rowNum"));
                        }
                    }
                    if (!"ERROR".equals(r.get("status"))) {
                        r.put("status", "MULTIPLE_PAYMENT");
                    }
                    r.put("isMultiplePayment", true);
                    r.put("multiplePaymentReason", "Multiple Payment: Customer has additional valid payment record in " + stepName + " file (" + otherRowsStr + ")");
                }
            }
        }
    }

    private boolean isSamePaymentTransaction(Map<String, Object> r1, Map<String, Object> r2, String stepName) {
        if ("NGEN".equalsIgnoreCase(stepName)) {
            return isDoubleEqual(r1.get("kwhImport"), r2.get("kwhImport"))
                && isDoubleEqual(r1.get("kwhExport"), r2.get("kwhExport"))
                && isDoubleEqual(r1.get("kwhUnitSales"), r2.get("kwhUnitSales"))
                && isDoubleEqual(r1.get("ngenUnitRate"), r2.get("ngenUnitRate"))
                && isDoubleEqual(r1.get("retentionMoney"), r2.get("retentionMoney"))
                && isDoubleEqual(r1.get("billSetOff"), r2.get("billSetOff"))
                && isDoubleEqual(r1.get("kwhSalesAmount"), r2.get("kwhSalesAmount"))
                && isDoubleEqual(r1.get("paymentSettled"), r2.get("paymentSettled"))
                && isDoubleEqual(r1.get("outstandingBalance"), r2.get("outstandingBalance"));
        } else if ("NPAY".equalsIgnoreCase(stepName)) {
            return isDoubleEqual(r1.get("energyPurchase"), r2.get("energyPurchase"))
                && isDoubleEqual(r1.get("billSetOff"), r2.get("billSetOff"))
                && isDoubleEqual(r1.get("retentionMoney"), r2.get("retentionMoney"))
                && isDoubleEqual(r1.get("payment"), r2.get("payment"));
        }
        return false;
    }

    private boolean isDoubleEqual(Object o1, Object o2) {
        if (o1 == null && o2 == null) return true;
        if (o1 == null || o2 == null) return false;
        if (o1 instanceof Number && o2 instanceof Number) {
            return Math.abs(((Number) o1).doubleValue() - ((Number) o2).doubleValue()) < 0.001;
        }
        double d1 = 0.0;
        double d2 = 0.0;
        try {
            if (o1 instanceof Number) d1 = ((Number) o1).doubleValue();
            else d1 = Double.parseDouble(String.valueOf(o1).trim().replace(",", ""));

            if (o2 instanceof Number) d2 = ((Number) o2).doubleValue();
            else d2 = Double.parseDouble(String.valueOf(o2).trim().replace(",", ""));
        } catch (Exception ignored) {
            return Objects.equals(o1, o2);
        }
        return Math.abs(d1 - d2) < 0.001;
    }

    private void updateSessionStage(ImportSession session) {
        if (session.getCebApproved() && session.getNgenApproved() && session.getNpayApproved()) {
            session.setStage("MAIN_DATASET_GENERATED");
        } else if (session.getCebApproved() && session.getNgenApproved()) {
            session.setStage("NGEN_APPROVED");
        } else if (session.getCebApproved()) {
            session.setStage("CEB_APPROVED");
        } else {
            session.setStage("MASTER_APPROVED");
        }
    }

    private LocalDate safeParseDate(String s) {
        if (s == null || s.trim().isEmpty()) return null;
        try { return LocalDate.parse(s.trim()); } catch (Exception e) { return null; }
    }

    private boolean isBlank(String s) { return s == null || s.trim().isEmpty(); }
    private boolean isNotBlank(String s) { return s != null && !s.trim().isEmpty(); }

    // ════════════════════════════════════════════════════════════════════
    //  STEP 4 — NPAY
    // ════════════════════════════════════════════════════════════════════

    /**
     * NPAY-specific column aliases (logical field -> accepted header variants).
     * Aliases are compared after normalization (lowercase, punctuation/space stripped),
     * so "Energy Purchase", "Energy Purches" and "Energy Purch." all resolve to energyPurchase.
     * This is intentionally isolated from the shared PreviewService.FIELD_ALIASES and from the
     * NGEN aliases so that improving NPAY header detection does not affect any other import step.
     */
    private static final LinkedHashMap<String, List<String>> NPAY_COLUMN_ALIASES = new LinkedHashMap<>();
    static {
        NPAY_COLUMN_ALIASES.put("accountNo", Arrays.asList(
                "accountno", "accountnumber", "acctno", "accno", "account", "acc"));
        NPAY_COLUMN_ALIASES.put("npayNetType", Arrays.asList(
                "nettype", "solartype", "systemtype", "npaynettype", "net", "type"));
        NPAY_COLUMN_ALIASES.put("npayName", Arrays.asList(
                "customername", "custname", "accountname", "consumername", "name"));
        NPAY_COLUMN_ALIASES.put("energyPurchase", Arrays.asList(
                "energypurchase", "energypurches", "energypurch", "energypurchased", "energybought",
                "purchaseenergy", "energy", "purchase", "purches"));
        NPAY_COLUMN_ALIASES.put("billSetOff", Arrays.asList(
                "billsetoff", "billsetof", "billset", "billsetoffamount",
                "billoutstandingsetoff", "billoutstdsetoff", "billoutsetoff", "billoutstandingsetof",
                "billoutstanding", "billoutstd", "billos", "outstandingsetoff", "setoffamount",
                "setoff", "setof", "outstanding"));
        NPAY_COLUMN_ALIASES.put("retentionMoney", Arrays.asList(
                "retentionmoney", "retnmoney", "retmoney", "retention", "retn"));
        NPAY_COLUMN_ALIASES.put("payment", Arrays.asList(
                "payment", "paymentsettled", "paymentamount", "amountpaid", "netpayment", "paid", "pay"));
    }

    /**
     * Detect NPAY columns using flexible header normalization + abbreviation aliases.
     * Normalization ignores case, spaces and punctuation ('.', '-', '_', etc.).
     * Pass 1 resolves exact normalized matches; Pass 2 falls back to substring matches
     * for any fields still unmapped. A column is never assigned to more than one field.
     */
    private Map<String, Integer> detectNpayColumns(Sheet sheet, int headerRowIdx) {
        Map<String, Integer> result = new HashMap<>();
        Row headerRow = sheet.getRow(headerRowIdx);
        if (headerRow == null) return result;

        boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum()
                && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
        int lastCellNum = headerRow.getLastCellNum();
        if (hasSubHeader) {
            Row subRow = sheet.getRow(headerRowIdx + 1);
            if (subRow != null && subRow.getLastCellNum() > lastCellNum) {
                lastCellNum = subRow.getLastCellNum();
            }
        }

        List<String> cleanHeaders = new ArrayList<>();
        for (int col = 0; col < lastCellNum; col++) {
            String raw = previewService.getColCleanHeader(sheet, headerRowIdx, hasSubHeader, col);
            cleanHeaders.add(raw != null ? raw.toLowerCase().replaceAll("[^a-z0-9]", "") : "");
        }

        Set<Integer> used = new HashSet<>();

        // Pass 1 — exact normalized match
        for (Map.Entry<String, List<String>> entry : NPAY_COLUMN_ALIASES.entrySet()) {
            for (String alias : entry.getValue()) {
                String a = alias.toLowerCase().replaceAll("[^a-z0-9]", "");
                if (a.isEmpty()) continue;
                for (int col = 0; col < cleanHeaders.size(); col++) {
                    if (used.contains(col)) continue;
                    if (cleanHeaders.get(col).equals(a)) {
                        result.put(entry.getKey(), col);
                        used.add(col);
                        break;
                    }
                }
                if (result.containsKey(entry.getKey())) break;
            }
        }

        // Pass 2 — substring fallback for still-unmapped fields
        for (Map.Entry<String, List<String>> entry : NPAY_COLUMN_ALIASES.entrySet()) {
            if (result.containsKey(entry.getKey())) continue;
            for (String alias : entry.getValue()) {
                String a = alias.toLowerCase().replaceAll("[^a-z0-9]", "");
                if (a.isEmpty()) continue;
                for (int col = 0; col < cleanHeaders.size(); col++) {
                    if (used.contains(col)) continue;
                    String h = cleanHeaders.get(col);
                    if (!h.isEmpty() && h.contains(a)) {
                        result.put(entry.getKey(), col);
                        used.add(col);
                        break;
                    }
                }
                if (result.containsKey(entry.getKey())) break;
            }
        }

        return result;
    }

    public Map<String, Object> previewNpay(byte[] fileBytes, String filename, Long sessionId) throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();

        try (InputStream is = new ByteArrayInputStream(fileBytes);
             Workbook workbook = WorkbookFactory.create(is)) {

            Sheet sheet = workbook.getSheetAt(0);
            int headerRowIdx = previewService.findHeaderRowIndex(sheet);
            Map<String, Integer> npayCols = detectNpayColumns(sheet, headerRowIdx);

            boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
            int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
            int lastRow = sheet.getLastRowNum();

            for (int r = dataStart; r <= lastRow; r++) {
                Row row = sheet.getRow(r);
                if (row == null || isRowEmpty(row)) continue;

                // Read values directly from the uploaded Excel file — no calculations, no comparisons.
                String accountNo        = strVal(row, npayCols.get("accountNo"));
                String npayNetType      = strVal(row, npayCols.get("npayNetType"));
                String npayName         = strVal(row, npayCols.get("npayName"));
                Double energyPurchase   = numVal(row, npayCols.get("energyPurchase"));
                Double billSetOff       = numVal(row, npayCols.get("billSetOff"));
                Double retentionMoney   = numVal(row, npayCols.get("retentionMoney"));
                Double payment          = numVal(row, npayCols.get("payment"));

                String cleanAcc = accountNo != null ? accountNo.trim() : "";

                Map<String, Object> rowData = new LinkedHashMap<>();
                rowData.put("rowNum", r + 1);
                rowData.put("accountNo", cleanAcc);
                rowData.put("npayNetType", npayNetType != null ? npayNetType : "");
                rowData.put("npayName", npayName != null ? npayName : "");
                rowData.put("energyPurchase", energyPurchase != null ? energyPurchase : 0.0);
                rowData.put("billSetOff", billSetOff != null ? billSetOff : 0.0);
                rowData.put("retentionMoney", retentionMoney != null ? retentionMoney : 0.0);
                rowData.put("payment", payment != null ? payment : 0.0);

                List<String> errors = new ArrayList<>();
                List<String> warnings = new ArrayList<>();

                if (cleanAcc.isEmpty()) {
                    errors.add("Account No is missing");
                } else if (!cleanAcc.matches("\\d+")) {
                    errors.add("Invalid Account Number: Only numeric values are allowed.");
                } else if (cleanAcc.length() != 10) {
                    errors.add("Account number must be a valid 10-digit numeric string");
                }

                if (npayNetType == null || npayNetType.trim().isEmpty()) {
                    errors.add("Net Type is missing");
                }
                if (npayName == null || npayName.trim().isEmpty()) {
                    errors.add("Name is missing");
                }
                if (energyPurchase == null) errors.add("Energy Purchase is missing or invalid");
                if (billSetOff == null) errors.add("Bill Set Off is missing or invalid");
                if (retentionMoney == null) errors.add("Retention Money is missing or invalid");
                if (payment == null) errors.add("Payment is missing or invalid");

                rowData.put("errors", errors);
                rowData.put("warnings", warnings);
                rowData.put("status", errors.isEmpty() ? "VALID" : "ERROR");
                rows.add(rowData);
            }
        }

        // Run duplicate detection
        detectDuplicates(rows, "NPAY");

        int errorCount = 0;
        int warningCount = 0;
        int duplicateCount = 0;
        int multiplePaymentCount = 0;
        int validCount = 0;
        for (Map<String, Object> r : rows) {
            String status = (String) r.get("status");
            if ("ERROR".equals(status)) {
                errorCount++;
            } else if ("WARNING".equals(status)) {
                warningCount++;
            } else if ("DUPLICATE".equals(status)) {
                duplicateCount++;
            } else if ("MULTIPLE_PAYMENT".equals(status)) {
                multiplePaymentCount++;
                validCount++;
            } else if ("VALID".equals(status)) {
                validCount++;
            }
        }

        // Cache parsed preview rows in fast in-memory Hash Map for immediate O(1) Proceed step
        String fHash = computeFileHash(fileBytes);
        if (!fHash.isEmpty()) {
            NPAY_PREVIEW_ROWS_CACHE.put(fHash, rows);
        }
        if (filename != null && !filename.trim().isEmpty()) {
            NPAY_PREVIEW_ROWS_CACHE.put(filename.trim(), rows);
        }
        if (sessionId != null) {
            NPAY_PREVIEW_ROWS_CACHE.put(sessionId + "-NPAY", rows);
            NPAY_PREVIEW_ROWS_CACHE.put(String.valueOf(sessionId), rows);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("filename", filename);
        result.put("fileType", "NPAY");
        result.put("totalRows", rows.size());
        result.put("validCount", validCount);
        result.put("warningCount", warningCount);
        result.put("duplicateCount", duplicateCount);
        result.put("multiplePaymentCount", multiplePaymentCount);
        result.put("errorCount", errorCount);
        result.put("rows", rows);
        return result;
    }

    @Transactional
    public Map<String, Object> approveNpay(byte[] fileBytes, String username, Long sessionId,
                                            Map<String, Map<String, Object>> corrections, boolean isAdmin) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));
        if ("PENDING_MASTER".equals(session.getStage())) {
            throw new IllegalStateException("Master Data must be approved first. Current stage: " + session.getStage());
        }

        List<Map<String, Object>> processedRows = new ArrayList<>();
        int skippedCount = 0;

        // FAST PATH VIA HASHING:
        // Check if pre-parsed rows from previewNpay are available in the in-memory cache
        List<Map<String, Object>> previewRows = null;
        if (sessionId != null) {
            previewRows = NPAY_PREVIEW_ROWS_CACHE.get(sessionId + "-NPAY");
            if (previewRows == null) previewRows = NPAY_PREVIEW_ROWS_CACHE.get(String.valueOf(sessionId));
        }
        if (previewRows == null && fileBytes != null) {
            previewRows = NPAY_PREVIEW_ROWS_CACHE.get(computeFileHash(fileBytes));
        }

        if (previewRows != null && !previewRows.isEmpty()) {
            for (Map<String, Object> origRow : previewRows) {
                String accountNo        = strVal(origRow.get("accountNo"));
                String npayNetType      = strVal(origRow.get("npayNetType"));
                String npayName         = strVal(origRow.get("npayName"));
                Double energyPurchase   = parseDouble(origRow.get("energyPurchase"));
                Double billSetOff       = parseDouble(origRow.get("billSetOff"));
                Double retentionMoney   = parseDouble(origRow.get("retentionMoney"));
                Double payment          = parseDouble(origRow.get("payment"));

                String rowNumStr = String.valueOf(origRow.get("rowNum"));
                Map<String, Object> corr = null;
                if (corrections != null) {
                    if (corrections.containsKey(rowNumStr)) {
                        corr = corrections.get(rowNumStr);
                    } else if (accountNo != null && corrections.containsKey(accountNo.trim())) {
                        corr = corrections.get(accountNo.trim());
                    }
                }

                if (corr != null) {
                    if (corr.containsKey("accountNo"))      accountNo = (String) corr.get("accountNo");
                    if (corr.containsKey("npayName"))        npayName  = (String) corr.get("npayName");
                    if (corr.containsKey("npayNetType"))     npayNetType = (String) corr.get("npayNetType");
                    if (corr.containsKey("energyPurchase")) {
                        energyPurchase = parseDouble(corr.get("energyPurchase"));
                    }
                    if (corr.containsKey("billSetOff")) {
                        billSetOff = parseDouble(corr.get("billSetOff"));
                    }
                    if (corr.containsKey("retentionMoney")) {
                        retentionMoney = parseDouble(corr.get("retentionMoney"));
                    }
                    if (corr.containsKey("payment")) {
                        payment = parseDouble(corr.get("payment"));
                    }
                }

                if (accountNo == null || accountNo.trim().isEmpty() || !accountNo.trim().matches("\\d+") || accountNo.trim().length() != 10) {
                    skippedCount++;
                    continue;
                }
                accountNo = accountNo.trim();

                if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                    auditLogService.log("EXCEL_ROW_DELETED", String.format("NPAY Row %s (Account %s) excluded from batch during import.", rowNumStr, accountNo));
                    skippedCount++;
                    continue;
                }

                Map<String, Object> rowData = new LinkedHashMap<>();
                rowData.put("rowNum", origRow.get("rowNum"));
                rowData.put("accountNo", accountNo);
                rowData.put("npayNetType", npayNetType != null ? npayNetType : "");
                rowData.put("npayName", npayName != null ? npayName : "");
                rowData.put("energyPurchase", energyPurchase != null ? energyPurchase : 0.0);
                rowData.put("billSetOff", billSetOff != null ? billSetOff : 0.0);
                rowData.put("retentionMoney", retentionMoney != null ? retentionMoney : 0.0);
                rowData.put("payment", payment != null ? payment : 0.0);

                processedRows.add(rowData);
            }
        } else {
            try (InputStream is = new ByteArrayInputStream(fileBytes);
                 Workbook workbook = WorkbookFactory.create(is)) {

                Sheet sheet = workbook.getSheetAt(0);
                int headerRowIdx = previewService.findHeaderRowIndex(sheet);
                Map<String, Integer> npayCols = detectNpayColumns(sheet, headerRowIdx);

                boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
                int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
                int lastRow = sheet.getLastRowNum();

                for (int r = dataStart; r <= lastRow; r++) {
                    Row row = sheet.getRow(r);
                    if (row == null || isRowEmpty(row)) continue;

                    // Read values directly from the uploaded Excel file — no calculations, no comparisons.
                    String accountNo        = strVal(row, npayCols.get("accountNo"));
                    String npayNetType      = strVal(row, npayCols.get("npayNetType"));
                    String npayName         = strVal(row, npayCols.get("npayName"));
                    Double energyPurchase   = numVal(row, npayCols.get("energyPurchase"));
                    Double billSetOff       = numVal(row, npayCols.get("billSetOff"));
                    Double retentionMoney   = numVal(row, npayCols.get("retentionMoney"));
                    Double payment          = numVal(row, npayCols.get("payment"));

                    String rowNumStr = String.valueOf(r + 1);
                    Map<String, Object> corr = null;
                    if (corrections != null) {
                        if (corrections.containsKey(rowNumStr)) {
                            corr = corrections.get(rowNumStr);
                        } else if (accountNo != null && corrections.containsKey(accountNo.trim())) {
                            corr = corrections.get(accountNo.trim());
                        }
                    }

                    if (corr != null) {
                        if (corr.containsKey("accountNo"))      accountNo = (String) corr.get("accountNo");
                        if (corr.containsKey("npayName"))        npayName  = (String) corr.get("npayName");
                        if (corr.containsKey("npayNetType"))     npayNetType = (String) corr.get("npayNetType");
                        if (corr.containsKey("energyPurchase")) {
                            energyPurchase = parseDouble(corr.get("energyPurchase"));
                        }
                        if (corr.containsKey("billSetOff")) {
                            billSetOff = parseDouble(corr.get("billSetOff"));
                        }
                        if (corr.containsKey("retentionMoney")) {
                            retentionMoney = parseDouble(corr.get("retentionMoney"));
                        }
                        if (corr.containsKey("payment")) {
                            payment = parseDouble(corr.get("payment"));
                        }
                    }

                    if (accountNo == null || accountNo.trim().isEmpty() || !accountNo.trim().matches("\\d+") || accountNo.trim().length() != 10) {
                        skippedCount++;
                        continue;
                    }
                    accountNo = accountNo.trim();

                    if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                        auditLogService.log("EXCEL_ROW_DELETED", String.format("NPAY Row %d (Account %s) excluded from batch during import.", r + 1, accountNo));
                        skippedCount++;
                        continue;
                    }

                    Map<String, Object> rowData = new LinkedHashMap<>();
                    rowData.put("rowNum", r + 1);
                    rowData.put("accountNo", accountNo);
                    rowData.put("npayNetType", npayNetType != null ? npayNetType : "");
                    rowData.put("npayName", npayName != null ? npayName : "");
                    rowData.put("energyPurchase", energyPurchase != null ? energyPurchase : 0.0);
                    rowData.put("billSetOff", billSetOff != null ? billSetOff : 0.0);
                    rowData.put("retentionMoney", retentionMoney != null ? retentionMoney : 0.0);
                    rowData.put("payment", payment != null ? payment : 0.0);

                    processedRows.add(rowData);
                }
            }
        }

        saveNpayDataToStaging(sessionId, processedRows);

        session.setNpayApproved(true);
        session.setNpayCount(processedRows.size());
        updateSessionStage(session);
        sessionRepository.save(session);

        if (session.allFilesApproved()) {
            generateMainDataset(sessionId);
        }

        auditLogService.log("NPAY_APPROVED",
                String.format("NPAY approved by %s for session %d. Records cached: %d, Skipped: %d",
                        username, sessionId, processedRows.size(), skippedCount));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("stage", session.getStage());
        result.put("npayCount", processedRows.size());
        result.put("allFilesApproved", session.allFilesApproved());
        result.put("message", String.format("NPAY data cached successfully. %d records cached.", processedRows.size()));
        return result;
    }

    private int stageOfficerNpayData(
            List<Map<String, Object>> masterStaged,
            Map<String, Map<String, String>> cebData,
            Map<String, Map<String, Object>> stagedNgen,
            byte[] fileBytes,
            Long sessionId,
            Long uploadId,
            Map<String, Map<String, Object>> corrections,
            String username
    ) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        int totalErrorRows = 0;

        // 1. Stage CUSTOMER_PROFILE rows
        for (Map<String, Object> stagedCust : masterStaged) {
            String accountNo = (String) stagedCust.get("accountNo");
            if (accountNo == null || accountNo.trim().isEmpty()) continue;
            accountNo = accountNo.trim();

            String rowNumStr = String.valueOf(stagedCust.get("rowNum"));
            Map<String, Object> corr = corrections != null ? corrections.get(rowNumStr) : null;
            if (corr == null && corrections != null) {
                corr = corrections.get(accountNo);
            }
            Map<String, Object> finalCustData = new LinkedHashMap<>(stagedCust);
            if (corr != null) {
                if (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted")))) {
                    continue;
                }
                finalCustData.putAll(corr);
            }

            String custAccountNo = finalCustData.get("accountNo") != null ? finalCustData.get("accountNo").toString() : "";
            String custName = finalCustData.get("customerName") != null ? finalCustData.get("customerName").toString() : "";
            String custAddress = finalCustData.get("customerAddress") != null ? finalCustData.get("customerAddress").toString() : "";
            String custMobile = finalCustData.get("mobileNo") != null ? finalCustData.get("mobileNo").toString() : "";
            String custBankCode = finalCustData.get("bankCode") != null ? finalCustData.get("bankCode").toString() : "";
            String custBranchCode = finalCustData.get("branchCode") != null ? finalCustData.get("branchCode").toString() : "";
            String custBankAcctNo = finalCustData.get("bankAccountNo") != null ? finalCustData.get("bankAccountNo").toString() : "";
            String custAgreementDate = finalCustData.get("agreementDate") != null ? finalCustData.get("agreementDate").toString() : "";
            Double custPanelCapacity = finalCustData.get("panelCapacity") != null && !finalCustData.get("panelCapacity").toString().isEmpty()
                    ? ((Number) finalCustData.get("panelCapacity")).doubleValue() : null;
            String custSolarType = ExcelValidationService.normalizeSolarType(finalCustData.get("solarType") != null ? finalCustData.get("solarType").toString() : "");
            String custCostCode = finalCustData.get("costCode") != null ? finalCustData.get("costCode").toString() : "";
            String custTariffType = finalCustData.get("tariffType") != null ? finalCustData.get("tariffType").toString() : "";
            String custBillingMode = ExcelValidationService.deriveLCode(custSolarType, custTariffType);
            finalCustData.put("billingMode", custBillingMode);
            String custRefNo = finalCustData.get("refNo") != null ? finalCustData.get("refNo").toString() : "";
            Double custUnitRate = finalCustData.get("unitRate") != null && !finalCustData.get("unitRate").toString().isEmpty()
                    ? ((Number) finalCustData.get("unitRate")).doubleValue() : null;

            int custRowNum = finalCustData.get("rowNum") != null ? Integer.parseInt(finalCustData.get("rowNum").toString()) : 0;

            ExcelValidationService.RowValidationResult valResult =
                    excelValidationService.validateCustomerRow(
                            "MasterData", custRowNum, custAccountNo, custName, custAddress, custMobile,
                            custBankCode, custBranchCode, custBankAcctNo, custAgreementDate,
                            custPanelCapacity, custSolarType, custCostCode, custBillingMode,
                            custRefNo, custUnitRate, custTariffType);

            String valStatus = valResult.hasErrors() ? "ERROR" : valResult.hasWarnings() ? "WARNING" : "VALID";

            List<Map<String, Object>> structuredErrors = new ArrayList<>();
            for (com.ceb.billing.models.ExcelValidationError err : valResult.getValidationMessages()) {
                Map<String, Object> errMap = new LinkedHashMap<>();
                errMap.put("field", err.getField());
                errMap.put("errorMessage", err.getErrorMessage());
                errMap.put("warning", err.isWarning());
                structuredErrors.add(errMap);
            }

            BillingUploadStaging staging = new BillingUploadStaging(
                    uploadId,
                    mapper.writeValueAsString(finalCustData),
                    valStatus,
                    mapper.writeValueAsString(structuredErrors),
                    "CUSTOMER_PROFILE"
            );
            billingUploadStagingRepository.save(staging);
            if (valResult.hasErrors()) totalErrorRows++;
        }

        // 2. Stage BILLING rows (NPAY merged with CEB/NGEN/Master)
        try (InputStream is = new ByteArrayInputStream(fileBytes);
             Workbook workbook = WorkbookFactory.create(is)) {

            Sheet sheet = workbook.getSheetAt(0);
            int headerRowIdx = previewService.findHeaderRowIndex(sheet);
            Map<String, Integer> colMap = previewService.autoDetectColumns(sheet, headerRowIdx);

            boolean hasSubHeader = headerRowIdx + 1 <= sheet.getLastRowNum() && previewService.isSubHeaderRow(sheet, headerRowIdx + 1);
            int dataStart = hasSubHeader ? headerRowIdx + 2 : headerRowIdx + 1;
            Map<String, Map<String, Object>> masterStagedMap = new HashMap<>();
            for (Map<String, Object> mc : masterStaged) {
                String mAcc = (String) mc.get("accountNo");
                if (mAcc != null && !mAcc.trim().isEmpty()) {
                    masterStagedMap.put(mAcc.trim(), mc);
                }
            }
            Map<String, Optional<Customer>> dbCustomerCache = new HashMap<>();
            int lastRow = sheet.getLastRowNum();

            for (int r = dataStart; r <= lastRow; r++) {
                Row row = sheet.getRow(r);
                if (row == null || isRowEmpty(row)) continue;

                String accountNo        = strVal(row, colMap.get("accountno"));
                Double energyPurchase   = numVal(row, colMap.get("energypurchase"));
                Double billSetOff       = numVal(row, colMap.get("billsetoff"));
                Double retentionMoney   = numVal(row, colMap.get("retentionmoney"));
                Double payment          = numVal(row, colMap.get("payment"));

                String rowNumStr = String.valueOf(r + 1);
                Map<String, Object> corr = null;
                if (corrections != null) {
                    if (corrections.containsKey(rowNumStr)) {
                        corr = corrections.get(rowNumStr);
                    } else if (accountNo != null && corrections.containsKey(accountNo)) {
                        corr = corrections.get(accountNo);
                    }
                }

                if (corr != null) {
                    if (corr.containsKey("accountNo")) accountNo = (String) corr.get("accountNo");
                    if (corr.containsKey("energyPurchase")) {
                        Object val = corr.get("energyPurchase");
                        energyPurchase = val instanceof Number ? ((Number) val).doubleValue() : val != null ? Double.parseDouble(val.toString()) : null;
                    }
                    if (corr.containsKey("billSetOff")) {
                        Object val = corr.get("billSetOff");
                        billSetOff = val instanceof Number ? ((Number) val).doubleValue() : val != null ? Double.parseDouble(val.toString()) : null;
                    }
                    if (corr.containsKey("retentionMoney")) {
                        Object val = corr.get("retentionMoney");
                        retentionMoney = val instanceof Number ? ((Number) val).doubleValue() : val != null ? Double.parseDouble(val.toString()) : null;
                    }
                    if (corr.containsKey("payment")) {
                        Object val = corr.get("payment");
                        payment = val instanceof Number ? ((Number) val).doubleValue() : val != null ? Double.parseDouble(val.toString()) : null;
                    }
                }

                if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                    continue;
                }

                if (accountNo == null || accountNo.trim().isEmpty() || !accountNo.trim().matches("\\d+") || accountNo.trim().length() != 10) {
                    continue;
                }
                accountNo = accountNo.trim();

                Map<String, Object> masterCust = masterStagedMap.get(accountNo);

                String customerName = "—";
                String solarType = null;
                Double unitRate = 0.0;
                Optional<Customer> cOpt = Optional.empty();
                if (masterCust != null) {
                    customerName = masterCust.get("customerName") != null ? masterCust.get("customerName").toString() : "—";
                    solarType = masterCust.get("solarType") != null ? masterCust.get("solarType").toString() : null;
                    unitRate = masterCust.get("unitRate") != null ? ((Number) masterCust.get("unitRate")).doubleValue() : 0.0;
                } else {
                    cOpt = dbCustomerCache.computeIfAbsent(accountNo, customerRepository::findById);
                    if (cOpt.isPresent()) {
                        Customer c = cOpt.get();
                        customerName = c.getCustomerName() != null ? c.getCustomerName() : "—";
                        solarType = c.getSolarType();
                        unitRate = c.getUnitRate() != null ? c.getUnitRate() : 0.0;
                    }
                }

                Map<String, String> cebRow = cebData.get(accountNo);
                String prevDateStr = cebRow != null ? cebRow.get("prevReadingDate") : null;
                String currDateStr = cebRow != null ? cebRow.get("currReadingDate") : null;

                Map<String, Object> ngenRow = stagedNgen.get(accountNo);
                Double kwhImport = ngenRow != null && ngenRow.get("kwhImport") != null ? ((Number) ngenRow.get("kwhImport")).doubleValue() : 0.0;
                Double kwhExport = ngenRow != null && ngenRow.get("kwhExport") != null ? ((Number) ngenRow.get("kwhExport")).doubleValue() : 0.0;
                Double kwhSales = kwhExport - kwhImport;

                Map<String, Object> finalBillingData = new LinkedHashMap<>();
                finalBillingData.put("rowNum", r + 1);
                finalBillingData.put("accountNo", accountNo);
                finalBillingData.put("customerName", customerName);
                finalBillingData.put("prevReadingDate", prevDateStr);
                finalBillingData.put("currReadingDate", currDateStr);
                finalBillingData.put("kwhImport", kwhImport);
                finalBillingData.put("kwhExport", kwhExport);
                finalBillingData.put("kwhSales", kwhSales);
                finalBillingData.put("unitRate", unitRate);
                finalBillingData.put("energyPurchase", energyPurchase != null ? energyPurchase : 0.0);
                finalBillingData.put("billSetOff", billSetOff != null ? billSetOff : 0.0);
                finalBillingData.put("retentionMoney", retentionMoney != null ? retentionMoney : 0.0);
                finalBillingData.put("payment", payment != null ? payment : 0.0);

                List<ExcelValidationError> errorsList = new ArrayList<>();
                boolean foundInDbOrMaster = masterCust != null || cOpt.isPresent();
                if (!foundInDbOrMaster) {
                    errorsList.add(new ExcelValidationError("NPAY", r + 1, "Account No",
                            "Account No not found in customer database or Master Data", false));
                }

                String npayNetType = colMap.get("solartype") != null ? strVal(row, colMap.get("solartype")) : null;
                if (solarType != null && npayNetType != null && !npayNetType.trim().isEmpty()) {
                    String normMasterType = ExcelValidationService.normalizeSolarType(solarType);
                    String normNpayType = ExcelValidationService.normalizeSolarType(npayNetType);
                    if (normMasterType != null && normNpayType != null && !normMasterType.equals(normNpayType)) {
                        errorsList.add(new ExcelValidationError("NPAY", r + 1, "Net Type",
                                String.format("Net Type Mismatch: NPAY='%s', Master Data='%s'", npayNetType, solarType), false));
                    }
                }

                String valStatus = errorsList.isEmpty() ? "VALID" : "ERROR";
                List<Map<String, Object>> structuredErrors = new ArrayList<>();
                for (ExcelValidationError err : errorsList) {
                    Map<String, Object> errMap = new LinkedHashMap<>();
                    errMap.put("field", err.getField());
                    errMap.put("errorMessage", err.getErrorMessage());
                    errMap.put("warning", err.isWarning());
                    structuredErrors.add(errMap);
                }

                BillingUploadStaging staging = new BillingUploadStaging(
                        uploadId,
                        mapper.writeValueAsString(finalBillingData),
                        valStatus,
                        mapper.writeValueAsString(structuredErrors),
                        "BILLING"
                );
                billingUploadStagingRepository.save(staging);
                if (!errorsList.isEmpty()) totalErrorRows++;
            }
        }
        return totalErrorRows;
    }

    private static class PaymentPair {
        final Map<String, Object> ngen;
        final Map<String, Object> npay;
        PaymentPair(Map<String, Object> ngen, Map<String, Object> npay) {
            this.ngen = ngen;
            this.npay = npay;
        }
    }

    private List<PaymentPair> pairPaymentObligations(List<Map<String, Object>> nList, List<Map<String, Object>> pList) {
        if (nList.isEmpty() && pList.isEmpty()) {
            return Collections.singletonList(new PaymentPair(null, null));
        }
        if (nList.isEmpty()) {
            List<PaymentPair> res = new ArrayList<>();
            for (Map<String, Object> p : pList) res.add(new PaymentPair(null, p));
            return res;
        }
        if (pList.isEmpty()) {
            List<PaymentPair> res = new ArrayList<>();
            for (Map<String, Object> n : nList) res.add(new PaymentPair(n, null));
            return res;
        }

        List<PaymentPair> pairs = new ArrayList<>();
        List<Map<String, Object>> remainingP = new ArrayList<>(pList);
        List<Map<String, Object>> unpairedN = new ArrayList<>();

        // Pass 1: Try to match by financial values (salesAmount/energyPurchase and paymentSettled/payment)
        for (Map<String, Object> n : nList) {
            Double nSales = numOrNull(n, "salesAmount");
            Double nPay = numOrNull(n, "paymentSettled");
            Map<String, Object> matchedP = null;
            for (Map<String, Object> p : remainingP) {
                Double pEnergy = numOrNull(p, "energyPurchase");
                Double pPay = numOrNull(p, "payment");
                boolean salesMatch = nSales != null && pEnergy != null && Math.abs(nSales - pEnergy) <= 0.05;
                boolean payMatch = nPay != null && pPay != null && Math.abs(nPay - pPay) <= 0.05;
                if (salesMatch || payMatch) {
                    matchedP = p;
                    break;
                }
            }
            if (matchedP != null) {
                remainingP.remove(matchedP);
                pairs.add(new PaymentPair(n, matchedP));
            } else {
                unpairedN.add(n);
            }
        }

        // Pass 2: Pair any remaining unpaired by index
        int matchIdx = 0;
        while (matchIdx < unpairedN.size() && !remainingP.isEmpty()) {
            pairs.add(new PaymentPair(unpairedN.get(matchIdx), remainingP.remove(0)));
            matchIdx++;
        }
        while (matchIdx < unpairedN.size()) {
            pairs.add(new PaymentPair(unpairedN.get(matchIdx), null));
            matchIdx++;
        }
        for (Map<String, Object> p : remainingP) {
            pairs.add(new PaymentPair(null, p));
        }
        return pairs;
    }

    @Transactional
    public void generateMainDataset(Long sessionId) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        List<Map<String, Object>> cebStaged = loadCebDataFromStaging(sessionId);
        Map<String, Map<String, Object>> cebMap = new HashMap<>();
        for (Map<String, Object> c : cebStaged) {
            String acc = (String) c.get("accountNo");
            if (acc != null) cebMap.put(acc.trim(), c);
        }

        List<Map<String, Object>> ngenStaged = loadNgenDataFromStaging(sessionId);
        Map<String, List<Map<String, Object>>> ngenAll = new LinkedHashMap<>();
        for (Map<String, Object> n : ngenStaged) {
            String acc = (String) n.get("accountNo");
            if (acc != null) {
                ngenAll.computeIfAbsent(acc.trim(), k -> new ArrayList<>()).add(n);
            }
        }

        List<Map<String, Object>> npayStaged = loadNpayDataFromStaging(sessionId);
        Map<String, List<Map<String, Object>>> npayAll = new LinkedHashMap<>();
        for (Map<String, Object> p : npayStaged) {
            String acc = (String) p.get("accountNo");
            if (acc != null) {
                npayAll.computeIfAbsent(acc.trim(), k -> new ArrayList<>()).add(p);
            }
        }

        List<Map<String, Object>> masterStaged = loadMasterDataFromStaging(sessionId);
        Map<String, Map<String, Object>> masterMap = new HashMap<>();
        for (Map<String, Object> m : masterStaged) {
            String mAcc = strVal(m.get("accountNo")).trim();
            if (!mAcc.isEmpty()) {
                masterMap.put(mAcc, m);
            }
        }

        // Candidate billing accounts for Step 5:
        // Must include all accounts from CEB Assist, NGEN, and NPAY.
        // Accounts present in CEB Assist but missing in NGEN and/or NPAY are evaluated
        // and marked as REJECTED with a clear reason so they are visible in the Rejected tab.
        Set<String> allAccounts = new LinkedHashSet<>();
        allAccounts.addAll(cebMap.keySet());
        allAccounts.addAll(ngenAll.keySet());
        allAccounts.addAll(npayAll.keySet());

        List<Map<String, Object>> mergedList = new ArrayList<>();
        List<Map<String, Object>> rejectedList = new ArrayList<>();
        Map<String, List<Map<String, Object>>> nDistinctByAcc = new LinkedHashMap<>();
        Map<String, List<Map<String, Object>>> nDuplicatesByAcc = new LinkedHashMap<>();
        Map<String, List<Map<String, Object>>> pDistinctByAcc = new LinkedHashMap<>();
        Map<String, List<Map<String, Object>>> pDuplicatesByAcc = new LinkedHashMap<>();
        Map<String, Double> genCustRateCache = new HashMap<>();
        int rowIdx = 1;

        for (String acc : allAccounts) {
            List<Map<String, Object>> nList = ngenAll.getOrDefault(acc, Collections.emptyList());
            List<Map<String, Object>> pList = npayAll.getOrDefault(acc, Collections.emptyList());

            // 1. Separate distinct payment obligations vs genuinely identical duplicate records
            List<Map<String, Object>> nDistinct = new ArrayList<>();
            List<Map<String, Object>> nDuplicates = new ArrayList<>();
            for (Map<String, Object> nRow : nList) {
                boolean isDup = false;
                for (Map<String, Object> distinctRow : nDistinct) {
                    if (isSamePaymentTransaction(distinctRow, nRow, "NGEN")) {
                        isDup = true;
                        break;
                    }
                }
                if (isDup) {
                    nDuplicates.add(nRow);
                } else {
                    nDistinct.add(nRow);
                }
            }
            nDistinctByAcc.put(acc, nDistinct);
            nDuplicatesByAcc.put(acc, nDuplicates);

            List<Map<String, Object>> pDistinct = new ArrayList<>();
            List<Map<String, Object>> pDuplicates = new ArrayList<>();
            for (Map<String, Object> pRow : pList) {
                boolean isDup = false;
                for (Map<String, Object> distinctRow : pDistinct) {
                    if (isSamePaymentTransaction(distinctRow, pRow, "NPAY")) {
                        isDup = true;
                        break;
                    }
                }
                if (isDup) {
                    pDuplicates.add(pRow);
                } else {
                    pDistinct.add(pRow);
                }
            }
            pDistinctByAcc.put(acc, pDistinct);
            pDuplicatesByAcc.put(acc, pDuplicates);

            // 2. Pair distinct payment obligations so each obligation forms its own merged row
            List<PaymentPair> pairs = pairPaymentObligations(nDistinct, pDistinct);
            int totalPairs = pairs.size();
            boolean isMultiPayment = totalPairs > 1;

            Map<String, Object> ceb = cebMap.get(acc);
            boolean hasCeb = ceb != null;
            String prevReadingDate = hasCeb ? (String) ceb.get("prevReadingDate") : null;
            String currReadingDate = hasCeb ? (String) ceb.get("currReadingDate") : null;
            String cebName = hasCeb ? (String) ceb.get("customerName") : null;

            for (int pairIdx = 0; pairIdx < totalPairs; pairIdx++) {
                PaymentPair pair = pairs.get(pairIdx);
                Map<String, Object> ngen = pair.ngen;
                Map<String, Object> npay = pair.npay;
                boolean hasNgen = ngen != null;
                boolean hasNpay = npay != null;

                Map<String, Object> row = new LinkedHashMap<>();
                row.put("rowNum", rowIdx++);
                row.put("accountNo", acc);

                Map<String, Object> masterCust = masterMap.get(acc);
                String refNo = masterCust != null && masterCust.get("refNo") != null ? masterCust.get("refNo").toString() : "—";
                String custName = cebName != null && !cebName.trim().isEmpty()
                        ? cebName
                        : (masterCust != null && masterCust.get("customerName") != null ? masterCust.get("customerName").toString() : "—");

                row.put("customerName", custName);
                row.put("customerAddress", masterCust != null && masterCust.get("customerAddress") != null ? masterCust.get("customerAddress").toString() : "—");
                row.put("refNo", refNo);
                row.put("costCode", masterCust != null && masterCust.get("costCode") != null ? masterCust.get("costCode").toString() : "—");
                row.put("mobileNo", masterCust != null && masterCust.get("mobileNo") != null ? masterCust.get("mobileNo").toString() : "—");
                row.put("panelCapacity", masterCust != null ? masterCust.get("panelCapacity") : null);
                row.put("agreementDate", masterCust != null ? masterCust.get("agreementDate") : null);
                row.put("bankCode", masterCust != null && masterCust.get("bankCode") != null ? masterCust.get("bankCode").toString() : "—");
                row.put("branchCode", masterCust != null && masterCust.get("branchCode") != null ? masterCust.get("branchCode").toString() : "—");
                row.put("bankAccountNo", masterCust != null && masterCust.get("bankAccountNo") != null ? masterCust.get("bankAccountNo").toString() : "—");
                row.put("solarType", masterCust != null ? masterCust.get("solarType") : null);
                row.put("tariffType", masterCust != null ? masterCust.get("tariffType") : null);
                row.put("billingMode", masterCust != null ? masterCust.get("billingMode") : null);

                row.put("hasCeb", hasCeb);
                row.put("hasNgen", hasNgen);
                row.put("hasNpay", hasNpay);
                row.put("ngenSourceCount", nDistinct.size());
                row.put("npaySourceCount", pDistinct.size());

                // ── 1. CEB Assist fields ──
                row.put("prevReadingDate", prevReadingDate);
                row.put("currReadingDate", currReadingDate);
                row.put("cebName", cebName != null ? cebName : "");

                // ── 2. NGEN fields ──
                Double kwhImport = numOrNull(ngen, "kwhImport");
                Double kwhExport = numOrNull(ngen, "kwhExport");
                Double kwhSales = numOrNull(ngen, "kwhSales");
                Double ngenUnitRate = numOrNull(ngen, "ngenUnitRate");
                Double ngenSalesAmount = numOrNull(ngen, "salesAmount");
                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && ngenSalesAmount != null && ngenSalesAmount > 0 && kwhSales != null && kwhSales > 0) {
                    ngenUnitRate = Math.round((ngenSalesAmount / kwhSales) * 100.0) / 100.0;
                }
                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && acc != null && !acc.trim().isEmpty()) {
                    ngenUnitRate = genCustRateCache.computeIfAbsent(acc.trim(), k -> {
                        try {
                            Optional<Customer> custOpt = customerRepository.findById(k);
                            if (custOpt.isPresent() && custOpt.get().getUnitRate() != null && custOpt.get().getUnitRate() > 0) {
                                return custOpt.get().getUnitRate();
                            }
                        } catch (Exception ignored) {}
                        return null;
                    });
                }
                Double ngenBillSetOff = numOrNull(ngen, "billSetOff");
                Double ngenRetentionMoney = numOrNull(ngen, "retentionMoney");
                Double ngenPaymentSettled = numOrNull(ngen, "paymentSettled");
                Double ngenOutstandingBalance = numOrNull(ngen, "outstandingBalance");
                String ngenNetType = hasNgen ? (String) ngen.get("ngenNetType") : null;

                row.put("kwhImport", kwhImport);
                row.put("kwhExport", kwhExport);
                row.put("kwhSales", kwhSales);
                row.put("ngenUnitRate", ngenUnitRate);
                row.put("unitRate", ngenUnitRate);
                row.put("ngenBillSetOff", ngenBillSetOff);
                row.put("ngenRetentionMoney", ngenRetentionMoney);
                row.put("ngenNetType", ngenNetType);
                row.put("salesAmount", ngenSalesAmount);
                row.put("paymentSettled", ngenPaymentSettled);
                row.put("outstandingBalance", ngenOutstandingBalance);

                // ── 3. NPAY fields ──
                String npayNetType = hasNpay ? (String) npay.get("npayNetType") : null;
                String npayName = hasNpay ? (String) npay.get("npayName") : null;
                Double npayEnergyPurchase = numOrNull(npay, "energyPurchase");
                Double npayBillSetOff = numOrNull(npay, "billSetOff");
                Double npayRetentionMoney = numOrNull(npay, "retentionMoney");
                Double npayPayment = numOrNull(npay, "payment");

                // Recover NGEN salesAmount if it was mistakenly placed into kwhSales (due to NGEN column labeled "kWh Sales")
                if ((ngenSalesAmount == null || ngenSalesAmount == 0.0) && kwhSales != null && kwhSales > 0) {
                    if ((npayEnergyPurchase != null && Math.abs(kwhSales - npayEnergyPurchase) <= 0.05)
                            || (kwhExport != null && kwhSales > kwhExport)) {
                        ngenSalesAmount = kwhSales;
                        if (kwhExport != null && kwhImport != null && kwhExport > kwhImport) {
                            kwhSales = kwhExport - kwhImport;
                        } else if (kwhExport != null && kwhExport > 0) {
                            kwhSales = kwhExport;
                        } else if (ngenUnitRate != null && ngenUnitRate > 0) {
                            kwhSales = Math.round((ngenSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                        }
                    }
                }

                if (kwhSales == null) {
                    if (kwhExport != null && kwhImport != null && kwhExport > kwhImport) {
                        kwhSales = kwhExport - kwhImport;
                    } else if (kwhExport != null && kwhExport > 0) {
                        kwhSales = kwhExport;
                    } else if (ngenSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                        kwhSales = Math.round((ngenSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                    }
                }

                if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && ngenSalesAmount != null && ngenSalesAmount > 0 && kwhSales != null && kwhSales > 0) {
                    ngenUnitRate = Math.round((ngenSalesAmount / kwhSales) * 100.0) / 100.0;
                }

                row.put("kwhSales", kwhSales);
                row.put("salesAmount", ngenSalesAmount);
                row.put("ngenUnitRate", ngenUnitRate);
                row.put("unitRate", ngenUnitRate);

                row.put("npayNetType", npayNetType);
                row.put("npayName", npayName);
                row.put("npayEnergyPurchase", npayEnergyPurchase);
                row.put("npayBillSetOff", npayBillSetOff);
                row.put("npayRetentionMoney", npayRetentionMoney);
                row.put("npayPayment", npayPayment);

                List<String> errors = new ArrayList<>();
                List<String> warnings = new ArrayList<>();
                List<String> missingFields = new ArrayList<>();
                List<String> mismatchFields = new ArrayList<>();

                // ── 4. Build merged equivalent fields (NGEN vs NPAY) ──
                Map<String, Object> mergedNetType = buildMergedType(ngenNetType, npayNetType);
                Map<String, Object> mergedEnergyPurchase = buildMergedNum(ngenSalesAmount, npayEnergyPurchase, hasNgen, hasNpay);
                Map<String, Object> mergedBillSetOff = buildMergedNum(ngenBillSetOff, npayBillSetOff, hasNgen, hasNpay);
                Map<String, Object> mergedRetentionMoney = buildMergedNum(ngenRetentionMoney, npayRetentionMoney, hasNgen, hasNpay);
                Map<String, Object> mergedPayment = buildMergedNum(ngenPaymentSettled, npayPayment, hasNgen, hasNpay);
                row.put("mergedNetType", mergedNetType);
                row.put("mergedEnergyPurchase", mergedEnergyPurchase);
                row.put("mergedBillSetOff", mergedBillSetOff);
                row.put("mergedRetentionMoney", mergedRetentionMoney);
                row.put("mergedPayment", mergedPayment);

                // Effective flat values (NPAY preferred when present, else NGEN) for Step 6 / finalize
                row.put("energyPurchase", effectiveNum(hasNpay, npayEnergyPurchase, ngenSalesAmount));
                row.put("billSetOff", effectiveNum(hasNpay, npayBillSetOff, ngenBillSetOff));
                row.put("retentionMoney", effectiveNum(hasNpay, npayRetentionMoney, ngenRetentionMoney));
                row.put("payment", effectiveNum(hasNpay, npayPayment, ngenPaymentSettled));

                // ── 5. Missing value detection across the three files ──
                if (!hasCeb) {
                    if (!(hasNgen && hasNpay)) {
                        errors.add("No CEB Assist data found for this account");
                        missingFields.add("CEB Assist record");
                    }
                } else {
                    if (isBlank(prevReadingDate)) { missingFields.add("Previous Reading Date (CEB)"); errors.add("Missing value: Previous Reading Date (CEB)"); }
                    if (isBlank(currReadingDate)) { missingFields.add("Current Reading Date (CEB)"); errors.add("Missing value: Current Reading Date (CEB)"); }
                }
                if (!hasNgen) {
                    errors.add("No NGEN billing data found for this account");
                    missingFields.add("NGEN record");
                } else {
                    if (kwhImport == null) { missingFields.add("kWh Import (NGEN)"); errors.add("Missing value: kWh Import (NGEN)"); }
                    if (kwhExport == null) { missingFields.add("kWh Export (NGEN)"); errors.add("Missing value: kWh Export (NGEN)"); }
                    if (kwhSales == null) { missingFields.add("kWh Unit Sales (NGEN)"); errors.add("Missing value: kWh Unit Sales (NGEN)"); }
                    if (ngenUnitRate == null) { missingFields.add("Unit Rate (NGEN)"); errors.add("Missing value: Unit Rate (NGEN)"); }
                    if (ngenSalesAmount == null) { missingFields.add("kWh Sales Amount (NGEN)"); errors.add("Missing value: kWh Sales Amount (NGEN)"); }
                    if (isBlank(ngenNetType)) { missingFields.add("Net Type (NGEN)"); errors.add("Missing value: Net Type (NGEN)"); }
                }
                if (!hasNpay) {
                    errors.add("No NPAY billing data found for this account");
                    missingFields.add("NPAY record");
                } else {
                    if (isBlank(npayName)) { missingFields.add("Name (NPAY)"); errors.add("Missing value: Name (NPAY)"); }
                    if (isBlank(npayNetType)) { missingFields.add("Net Type (NPAY)"); errors.add("Missing value: Net Type (NPAY)"); }
                    if (npayEnergyPurchase == null) { missingFields.add("Energy Purchase (NPAY)"); errors.add("Missing value: Energy Purchase (NPAY)"); }
                }

                // ── 6. Mismatch detection on merged fields ──
                if (Boolean.TRUE.equals(mergedNetType.get("mismatch"))) {
                    mismatchFields.add("Net Type");
                    warnings.add(String.format("Net Type mismatch: NGEN='%s', NPAY='%s'", ngenNetType, npayNetType));
                }
                if (Boolean.TRUE.equals(mergedEnergyPurchase.get("mismatch"))) {
                    mismatchFields.add("Energy Purchase / kWh Sales Amount");
                    warnings.add(String.format("Energy Purchase / kWh Sales Amount mismatch: NGEN=%.2f, NPAY=%.2f", ngenSalesAmount, npayEnergyPurchase));
                }
                if (Boolean.TRUE.equals(mergedBillSetOff.get("mismatch"))) {
                    mismatchFields.add("Bill Set Off");
                    warnings.add(String.format("Bill Set Off mismatch: NGEN=%.2f, NPAY=%.2f", ngenBillSetOff, npayBillSetOff));
                }
                if (Boolean.TRUE.equals(mergedRetentionMoney.get("mismatch"))) {
                    mismatchFields.add("Retention Money");
                    warnings.add(String.format("Retention Money mismatch: NGEN=%.2f, NPAY=%.2f", ngenRetentionMoney, npayRetentionMoney));
                }
                if (Boolean.TRUE.equals(mergedPayment.get("mismatch"))) {
                    mismatchFields.add("Payment");
                    warnings.add(String.format("Payment mismatch: NGEN=%.2f, NPAY=%.2f", ngenPaymentSettled, npayPayment));
                }

                // ── 7. Multiple payment classification (distinct obligations are kept as separate valid records) ──
                if (isMultiPayment) {
                    row.put("hasMultiplePayments", true);
                    row.put("isMultiplePayment", true);
                    row.put("multiplePaymentReason", "Multiple Payment: Customer has " + totalPairs + " distinct payment obligations (Payment Record " + (pairIdx + 1) + " of " + totalPairs + ")");
                }
                row.put("isDuplicateEntry", false);
                row.put("hasDuplicateSources", false);

                // ── 8. Errors: missing/invalid Account No ──
                if (acc == null || acc.trim().isEmpty()) {
                    errors.add("Account No is missing");
                }

                // ── 9. Incomplete merges: records present in CEB Assist but missing in NGEN and/or NPAY are marked REJECTED ──
                boolean isMissingNgen = !hasNgen;
                boolean isMissingNpay = !hasNpay;
                boolean isMissingBoth = isMissingNgen && isMissingNpay;

                boolean incomplete = false;
                if (hasCeb && (isMissingNgen || isMissingNpay)) {
                    incomplete = true;
                    row.put("rejected", true);
                    if (isMissingBoth) {
                        row.put("rejectionReason", "Missing in NGEN and NPAY");
                    } else if (isMissingNgen) {
                        row.put("rejectionReason", "Missing in NGEN");
                    } else {
                        row.put("rejectionReason", "Missing in NPAY");
                    }
                } else if (!hasCeb && isMissingBoth) {
                    incomplete = true;
                    row.put("rejected", true);
                    row.put("rejectionReason", "Incomplete merge — missing both NGEN generation and NPAY payment records");
                } else {
                    if (!hasCeb && !(hasNgen && hasNpay)) {
                        warnings.add("Reading dates missing from CEB Assist");
                    }
                    if (isMissingNpay) {
                        row.put("noNpay", true);
                    }
                    if (isMissingNgen) {
                        row.put("noNgen", true);
                    }
                }

                // ── 9b. Exclude zero payment records (payment == 0.00) from settlement ──
                Double paymentVal = parseDouble(row.get("payment"));
                boolean isZeroPayment = paymentVal != null && Math.abs(paymentVal) <= 1e-4;
                if (!incomplete && isZeroPayment) {
                    incomplete = true;
                    row.put("rejected", true);
                    row.put("rejectionReason", "Payment amount is 0.00 — zero payment excluded from settlement");
                }

                // ── 10. Status precedence: REJECTED > ERROR > WARNING > MULTIPLE_PAYMENT > VALID ──
                String status;
                if (incomplete) status = "REJECTED";
                else if (!errors.isEmpty()) status = "ERROR";
                else if (!warnings.isEmpty()) status = "WARNING";
                else if (isMultiPayment) status = "MULTIPLE_PAYMENT";
                else status = "VALID";

                row.put("errors", errors);
                row.put("warnings", warnings);
                row.put("missingFields", missingFields);
                row.put("mismatchFields", mismatchFields);
                row.put("status", status);

                if (incomplete) rejectedList.add(row);
                else mergedList.add(row);
            }
        }

        // ── Build separate duplicate-record rows ONLY for actual duplicate repeats ──
        List<Map<String, Object>> dupEntries = new ArrayList<>();
        for (String acc : allAccounts) {
            List<Map<String, Object>> nDuplicates = nDuplicatesByAcc.getOrDefault(acc, Collections.emptyList());
            List<Map<String, Object>> pDuplicates = pDuplicatesByAcc.getOrDefault(acc, Collections.emptyList());
            List<Map<String, Object>> nDistinct = nDistinctByAcc.getOrDefault(acc, Collections.emptyList());
            List<Map<String, Object>> pDistinct = pDistinctByAcc.getOrDefault(acc, Collections.emptyList());

            if (!nDuplicates.isEmpty()) {
                Object originalRowNum = nDistinct.isEmpty() ? null : nDistinct.get(0).get("rowNum");
                for (Map<String, Object> n : nDuplicates) {
                    dupEntries.add(buildDuplicateEntryRow(rowIdx++, acc, true, n,
                            "Duplicate Record: identical payment transaction repeated in NGEN file (Row #" + n.get("rowNum") + ")",
                            "NGEN duplicate record", false, originalRowNum));
                }
            }
            if (!pDuplicates.isEmpty()) {
                Object originalRowNum = pDistinct.isEmpty() ? null : pDistinct.get(0).get("rowNum");
                for (Map<String, Object> p : pDuplicates) {
                    dupEntries.add(buildDuplicateEntryRow(rowIdx++, acc, false, p,
                            "Duplicate Record: identical payment transaction repeated in NPAY file (Row #" + p.get("rowNum") + ")",
                            "NPAY duplicate record", false, originalRowNum));
                }
            }
        }
        MAIN_DUP_CACHE.put(sessionId, dupEntries);
        MAIN_REJECTED_CACHE.put(sessionId, rejectedList);

        MAIN_DATA_CACHE.put(sessionId, mergedList);
        session.setStage("MAIN_DATASET_GENERATED");
        sessionRepository.save(session);
    }

    public List<Map<String, Object>> getMainDataset(Long sessionId) {
        return MAIN_DATA_CACHE.getOrDefault(sessionId, new ArrayList<>());
    }

    @Transactional
    public Map<String, Object> approveMainDataset(Long sessionId, String username,
                                                  Map<String, Map<String, Object>> corrections) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        List<Map<String, Object>> mainDataset = getMainDataset(sessionId);
        if (mainDataset.isEmpty()) {
            throw new IllegalStateException("No Main Dataset found. Please approve files first.");
        }

        List<Map<String, Object>> correctedDataset = new ArrayList<>();
        for (Map<String, Object> row : mainDataset) {
            String accountNo = (String) row.get("accountNo");
            String rowNumStr = String.valueOf(row.get("rowNum"));

            Map<String, Object> corr = null;
            if (corrections != null) {
                if (corrections.containsKey(rowNumStr)) {
                    corr = corrections.get(rowNumStr);
                } else if (accountNo != null && corrections.containsKey(accountNo)) {
                    corr = corrections.get(accountNo);
                }
            }

            if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                Map<String, Object> finalRow = new LinkedHashMap<>(row);
                finalRow.put("deleted", true);
                correctedDataset.add(finalRow);
                continue;
            }

            Map<String, Object> finalRow = new LinkedHashMap<>(row);
            if (corr != null) {
                finalRow.putAll(corr);
            }
            revalidateMergedRow(finalRow);
            if (Boolean.TRUE.equals(finalRow.get("rejected")) || "REJECTED".equalsIgnoreCase(strVal(finalRow.get("status")))) {
                continue;
            }
            correctedDataset.add(finalRow);
        }

        MAIN_DATA_CACHE.put(sessionId, correctedDataset);

        // Rejected (incomplete merge) rows are review-only for Step 5 and not carried downstream
        MAIN_REJECTED_CACHE.remove(sessionId);

        session.setStage("MAIN_DATASET_APPROVED");
        sessionRepository.save(session);

        auditLogService.log("MAIN_DATASET_APPROVED",
                String.format("Main Dataset cross-file validation approved by %s for session %d.", username, sessionId));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("stage", "MAIN_DATASET_APPROVED");
        result.put("message", "Main dataset cross-file validation approved successfully.");
        return result;
    }

    /**
     * Re-applies corrections and recomputes merge/mismatch/duplicate/status for every row without
     * advancing the session stage. Used by the Step 5 "Revalidate" action so officers can see the
     * effect of their edits before approving. Deleted rows are dropped from the returned dataset.
     */
    @Transactional
    public List<Map<String, Object>> revalidateMainDataset(Long sessionId,
                                                           Map<String, Map<String, Object>> corrections) {
        List<Map<String, Object>> mainDataset = getMainDataset(sessionId);
        if (mainDataset.isEmpty()) {
            try {
                generateMainDataset(sessionId);
                mainDataset = getMainDataset(sessionId);
            } catch (Exception ignored) {}
        }
        if (mainDataset.isEmpty()) {
            throw new IllegalStateException("No Main Dataset found. Please approve files first.");
        }

        // Revalidate the merged primary rows (kept in MAIN_DATA_CACHE, used downstream).
        List<Map<String, Object>> revalidatedMain = applyCorrectionsAndRevalidate(mainDataset, corrections);
        // Revalidate the review-only rejected (incomplete merge / zero payment) rows separately (kept in MAIN_REJECTED_CACHE).
        List<Map<String, Object>> rejected = MAIN_REJECTED_CACHE.getOrDefault(sessionId, new ArrayList<>());
        List<Map<String, Object>> revalidatedRejected = applyCorrectionsAndRevalidate(rejected, corrections);

        List<Map<String, Object>> newMain = new ArrayList<>();
        List<Map<String, Object>> finalRejected = new ArrayList<>();

        for (Map<String, Object> r : revalidatedMain) {
            if (Boolean.TRUE.equals(r.get("rejected")) || "REJECTED".equalsIgnoreCase(strVal(r.get("status")))) {
                finalRejected.add(r);
            } else {
                newMain.add(r);
            }
        }
        for (Map<String, Object> r : revalidatedRejected) {
            if (Boolean.TRUE.equals(r.get("rejected")) || "REJECTED".equalsIgnoreCase(strVal(r.get("status")))) {
                finalRejected.add(r);
            } else {
                newMain.add(r);
            }
        }

        MAIN_DATA_CACHE.put(sessionId, newMain);
        MAIN_REJECTED_CACHE.put(sessionId, finalRejected);

        // Revalidate the display-only duplicate rows separately (kept in MAIN_DUP_CACHE).
        List<Map<String, Object>> dups = MAIN_DUP_CACHE.getOrDefault(sessionId, new ArrayList<>());
        MAIN_DUP_CACHE.put(sessionId, applyCorrectionsAndRevalidate(dups, corrections));

        return getMainDatasetWithDuplicates(sessionId);
    }

    // Applies row-keyed corrections (skipping deleted rows) and revalidates each surviving row.
    private List<Map<String, Object>> applyCorrectionsAndRevalidate(List<Map<String, Object>> rows,
                                                                    Map<String, Map<String, Object>> corrections) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            String accountNo = (String) row.get("accountNo");
            String rowNumStr = String.valueOf(row.get("rowNum"));

            Map<String, Object> corr = null;
            if (corrections != null) {
                if (corrections.containsKey(rowNumStr)) {
                    corr = corrections.get(rowNumStr);
                } else if (accountNo != null && corrections.containsKey(accountNo)) {
                    corr = corrections.get(accountNo);
                }
            }

            if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                continue;
            }

            Map<String, Object> finalRow = new LinkedHashMap<>(row);
            if (corr != null) {
                finalRow.putAll(corr);
            }
            revalidateMergedRow(finalRow);
            out.add(finalRow);
        }
        return out;
    }

    // ════════════════════════════════════════════════════════════════════
    //  STEP 6 — MASTER DATA COMPARISON
    // ════════════════════════════════════════════════════════════════════

    /**
     * Formats a Unit Rate for display in a mismatch message, trimming redundant
     * trailing zeros (e.g. 25.0 → "25", 25.50 → "25.5") without altering the value.
     */
    private String formatUnitRate(Double v) {
        if (v == null) return "—";
        return java.math.BigDecimal.valueOf(v).stripTrailingZeros().toPlainString();
    }

    @Transactional
    public Map<String, Object> compareWithMasterData(Long sessionId) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        if (!"MAIN_DATASET_APPROVED".equals(session.getStage())
                && !"MASTER_COMPARISON_GENERATED".equals(session.getStage())
                && !"MASTER_COMPARISON_APPROVED".equals(session.getStage())
                && !"COMPLETED".equals(session.getStage())) {
            throw new IllegalStateException("Main Dataset must be approved first. Current stage: " + session.getStage());
        }

        List<Map<String, Object>> mainDataset = getMainDataset(sessionId);
        if (mainDataset.isEmpty()) {
            throw new IllegalStateException("No Main Dataset found. Please complete Step 5 first.");
        }

        // Load Master Data
        List<Map<String, Object>> masterStaged = loadMasterDataFromStaging(sessionId);
        Map<String, Map<String, Object>> masterMap = new HashMap<>();
        for (Map<String, Object> m : masterStaged) {
            String acc = (String) m.get("accountNo");
            if (acc != null) masterMap.put(acc.trim(), m);
        }

        // ── Carry the approved NGEN "Outstanding Balance" through to Step 6 ──
        //    Step 5 merges NGEN by first occurrence per Account No but does not copy the
        //    Outstanding Balance into the merged row. Map it here by Account No so it can be
        //    surfaced in the final Step 6 preview. The value is preserved exactly as imported
        //    from NGEN (Step 3) — no recalculation or modification. The first NGEN occurrence
        //    per account is used, matching the Step 5 merge choice.
        Map<String, Object> ngenOutstandingByAcc = new HashMap<>();
        for (Map<String, Object> n : loadNgenDataFromStaging(sessionId)) {
            String nAcc = n.get("accountNo") != null ? n.get("accountNo").toString().trim() : null;
            if (nAcc == null || nAcc.isEmpty()) continue;
            ngenOutstandingByAcc.putIfAbsent(nAcc, n.get("outstandingBalance"));
        }

        // Tracks approved Master Data accounts that were matched by a Main Data Set row, so the
        // remaining (unmatched) Master Data records can be preserved as base rows afterwards.
        Set<String> matchedMasterAccounts = java.util.concurrent.ConcurrentHashMap.newKeySet();
        Map<String, Optional<Customer>> dbCustomerCache = new java.util.concurrent.ConcurrentHashMap<>();
        Set<String> nonMasterAccounts = new HashSet<>();
        for (Map<String, Object> r : mainDataset) {
            String a = (String) r.get("accountNo");
            if (a != null && !masterMap.containsKey(a.trim())) {
                nonMasterAccounts.add(a.trim());
            }
        }
        if (!nonMasterAccounts.isEmpty()) {
            try {
                customerRepository.findAllById(nonMasterAccounts).forEach(c -> {
                    if (c.getAccountNo() != null) {
                        dbCustomerCache.put(c.getAccountNo().trim(), Optional.of(c));
                    }
                });
            } catch (Exception ignored) {}
        }

        Set<String> nameApprovedAccts = NAME_APPROVED_CACHE.getOrDefault(sessionId, Collections.emptySet());
        Map<String, String> netTypeApprovedMap = NET_TYPE_APPROVED_CACHE.getOrDefault(sessionId, Collections.emptyMap());
        Map<String, String> unitRateApprovedMap = UNIT_RATE_APPROVED_CACHE.getOrDefault(sessionId, Collections.emptyMap());

        List<Map<String, Object>> enrichedList = mainDataset.parallelStream().map(row -> {
            Map<String, Object> enriched = new LinkedHashMap<>(row);
            String acc = (String) row.get("accountNo");

            // Surface the NGEN Outstanding Balance for this Account No, preserving the imported
            // value exactly. If NGEN has no matching record the field stays empty (null).
            if (acc != null && ngenOutstandingByAcc.containsKey(acc.trim())) {
                enriched.put("outstandingBalance", ngenOutstandingByAcc.get(acc.trim()));
            }

            Map<String, Object> masterCust = masterMap.get(acc);
            List<String> errors = new ArrayList<>();
            Object errorsObj = row.get("errors");
            if (errorsObj instanceof List) {
                for (Object o : (List<?>) errorsObj) {
                    if (o != null) errors.add(o.toString());
                }
            }
            List<String> warnings = new ArrayList<>();
            Object warningsObj = row.get("warnings");
            if (warningsObj instanceof List) {
                for (Object o : (List<?>) warningsObj) {
                    if (o != null) warnings.add(o.toString());
                }
            }

            if (masterCust != null) {
                // Enrich with Master Data profile
                String masterName = masterCust.get("customerName") != null ? masterCust.get("customerName").toString() : "—";
                String masterAddress = masterCust.get("customerAddress") != null ? masterCust.get("customerAddress").toString() : "—";
                String masterRefNo = masterCust.get("refNo") != null ? masterCust.get("refNo").toString() : "—";
                String masterCostCode = masterCust.get("costCode") != null ? masterCust.get("costCode").toString() : "—";
                String masterMobile = masterCust.get("mobileNo") != null ? masterCust.get("mobileNo").toString() : "—";
                Double masterPanelCap = parseDouble(masterCust.get("panelCapacity"));
                String masterAgrDate = masterCust.get("agreementDate") != null ? masterCust.get("agreementDate").toString() : null;
                String masterBankCode = masterCust.get("bankCode") != null ? masterCust.get("bankCode").toString() : "—";
                String masterBranchCode = masterCust.get("branchCode") != null ? masterCust.get("branchCode").toString() : "—";
                String masterBankAcct = masterCust.get("bankAccountNo") != null ? masterCust.get("bankAccountNo").toString() : "—";
                String masterSolarType = masterCust.get("solarType") != null ? masterCust.get("solarType").toString() : null;
                String masterTariffType = masterCust.get("tariffType") != null ? masterCust.get("tariffType").toString() : null;
                String masterBillingMode = masterCust.get("billingMode") != null ? masterCust.get("billingMode").toString() : null;
                Double masterUnitRate = parseDouble(masterCust.get("unitRate"));

                enriched.put("customerName", masterName);
                enriched.put("customerAddress", masterAddress);
                enriched.put("refNo", masterRefNo);
                enriched.put("costCode", masterCostCode);
                enriched.put("mobileNo", masterMobile);
                enriched.put("panelCapacity", masterPanelCap);
                enriched.put("agreementDate", masterAgrDate);
                enriched.put("bankCode", masterBankCode);
                enriched.put("branchCode", masterBranchCode);
                enriched.put("bankAccountNo", masterBankAcct);
                enriched.put("solarType", masterSolarType);
                enriched.put("tariffType", masterTariffType);
                enriched.put("billingMode", masterBillingMode);
                enriched.put("unitRate", masterUnitRate);
                enriched.put("masterDataFound", true);

                // Cross-file comparisons with Master Data
                String ngenNetType = (String) row.get("ngenNetType");
                String npayNetType = (String) row.get("npayNetType");

                String mainNetType = (ngenNetType != null && !ngenNetType.trim().isEmpty())
                        ? ngenNetType
                        : (npayNetType != null && !npayNetType.trim().isEmpty() ? npayNetType : null);
                enriched.put("masterNetType", masterSolarType);
                enriched.put("mainNetType", mainNetType);
                if (masterSolarType != null && mainNetType != null) {
                    String normMaster = ExcelValidationService.normalizeSolarType(masterSolarType);
                    String normMain = ExcelValidationService.normalizeSolarType(mainNetType);
                    if (normMaster != null && normMain != null && !normMaster.equals(normMain)) {
                        String netSignature = normMaster + "|" + normMain;
                        String approvedSig = acc != null
                                ? netTypeApprovedMap.get(acc.trim())
                                : null;
                        if (approvedSig != null && approvedSig.equals(netSignature)) {
                            enriched.put("netTypeMatch", "MATCH");
                            enriched.put("netTypeApproved", true);
                        } else {
                            enriched.put("netTypeMatch", "MISMATCH");
                        }
                    } else {
                        enriched.put("netTypeMatch", "MATCH");
                    }
                }

                Object mainUnitRateObj = row.get("ngenUnitRate");
                Double mainUnitRate = mainUnitRateObj instanceof Number ? ((Number) mainUnitRateObj).doubleValue() : null;
                enriched.put("masterUnitRate", masterUnitRate);
                enriched.put("mainUnitRate", mainUnitRate);
                if (masterUnitRate != null && mainUnitRate != null
                        && Math.abs(masterUnitRate - mainUnitRate) > 1e-6) {
                    String rateSignature = formatUnitRate(masterUnitRate) + "|" + formatUnitRate(mainUnitRate);
                    String approvedSig = acc != null
                            ? unitRateApprovedMap.get(acc.trim())
                            : null;
                    if (approvedSig != null && approvedSig.equals(rateSignature)) {
                        enriched.put("unitRateMatch", "MATCH");
                        enriched.put("unitRateApproved", true);
                    } else {
                        enriched.put("unitRateMatch", "MISMATCH");
                    }
                } else if (masterUnitRate != null && mainUnitRate != null) {
                    enriched.put("unitRateMatch", "MATCH");
                }

                String npayName = (String) row.get("npayName");
                enriched.put("masterName", masterName);
                if (acc != null && nameApprovedAccts.contains(acc.trim())) {
                    enriched.put("nameMatch", "MATCH");
                    enriched.put("nameApproved", true);
                } else if (masterName != null && !"—".equals(masterName) && npayName != null && !npayName.trim().isEmpty()) {
                    enriched.put("nameMatch", namesMatch(masterName, npayName) ? "MATCH" : "MISMATCH");
                }

                if (acc != null) {
                    matchedMasterAccounts.add(acc.trim());
                    matchedMasterAccounts.add(acc);
                }
            } else {
                Optional<Customer> cOpt = acc != null ? dbCustomerCache.computeIfAbsent(acc.trim(), customerRepository::findById) : Optional.empty();
                if (cOpt.isPresent()) {
                    Customer c = cOpt.get();
                    enriched.put("customerName", c.getCustomerName() != null ? c.getCustomerName() : "—");
                    enriched.put("customerAddress", c.getCustomerAddress() != null ? c.getCustomerAddress() : "—");
                    enriched.put("refNo", c.getRefNo() != null ? c.getRefNo() : "—");
                    enriched.put("mobileNo", c.getMobileNo() != null ? c.getMobileNo() : "—");
                    enriched.put("bankCode", c.getBankCode() != null ? c.getBankCode() : "—");
                    enriched.put("branchCode", c.getBranchCode() != null ? c.getBranchCode() : "—");
                    enriched.put("bankAccountNo", c.getBankAccountNo() != null ? c.getBankAccountNo() : "—");
                    enriched.put("solarType", c.getSolarType());
                    enriched.put("billingMode", c.getExpenseCode() != null ? c.getExpenseCode().getExpCode() : null);
                    enriched.put("unitRate", c.getUnitRate());
                    enriched.put("masterDataFound", true);
                    enriched.put("isNewCustomer", false);
                } else {
                    enriched.put("masterDataFound", false);
                    enriched.put("isNewCustomer", true);
                }
            }

            enriched.put("errors", errors);
            enriched.put("warnings", warnings);
            enriched.put("status", !errors.isEmpty() ? "ERROR" : !warnings.isEmpty() ? "WARNING" : "VALID");
            return enriched;
        }).collect(java.util.stream.Collectors.toList());

        // ── Preserve Master Data records without billing as REJECTED for review ──────
        int nextRowNum = 0;
        for (Map<String, Object> e : enrichedList) {
            Object rn = e.get("rowNum");
            if (rn instanceof Number) nextRowNum = Math.max(nextRowNum, ((Number) rn).intValue());
        }
        for (Map<String, Object> m : masterStaged) {
            String mAcc = m.get("accountNo") != null ? m.get("accountNo").toString().trim() : null;
            if (mAcc == null || mAcc.isEmpty() || matchedMasterAccounts.contains(mAcc)) continue;

            Map<String, Object> enriched = new LinkedHashMap<>(m);
            enriched.put("accountNo", mAcc);
            enriched.put("rowNum", ++nextRowNum);
            enriched.put("masterDataFound", true);
            enriched.put("masterOnly", true);
            enriched.put("noBillingData", true);

            enriched.put("prevReadingDate", "—");
            enriched.put("currReadingDate", "—");
            enriched.put("kwhImport", null);
            enriched.put("kwhExport", null);
            enriched.put("kwhSales", null);
            enriched.put("energyPurchase", null);
            enriched.put("salesAmount", null);
            enriched.put("billSetOff", null);
            enriched.put("retentionMoney", null);
            enriched.put("payment", null);
            enriched.put("paymentSettled", null);
            enriched.put("outstandingBalance", null);

            List<String> errors = new ArrayList<>();
            List<String> warnings = new ArrayList<>();
            warnings.add("No matching Main Data Set (billing) record — imported fields marked as missing.");
            enriched.put("errors", errors);
            enriched.put("warnings", warnings);
            enriched.put("status", "REJECTED");
            enriched.put("rejected", true);
            enriched.put("rejectionReason", "Rejected / No Billing Data");
            enrichedList.add(enriched);
        }

        // ── Preserve the approved Master Data ordering ──────────────────────
        //    Display and finalize records in Master Data sequence, using Ref No
        //    as the primary sort key (e.g. 462-0001, 462-0002, … 462-0539). Rows
        //    without a usable Ref No keep their original Master Data order (the
        //    sort is stable). This only reorders rows — no comparison / merge /
        //    validation / approval logic is changed.
        enrichedList.sort((a, b) -> {
            String ra = refNoSortKey(a);
            String rb = refNoSortKey(b);
            boolean ea = ra.isEmpty();
            boolean eb = rb.isEmpty();
            if (ea && eb) return 0;
            if (ea) return 1;
            if (eb) return -1;
            return naturalCompare(ra, rb);
        });

        // Store enriched dataset (replaces the Step 5 dataset in cache)
        MAIN_DATA_CACHE.put(sessionId, enrichedList);
        session.setStage("MASTER_COMPARISON_GENERATED");
        sessionRepository.save(session);

        Map<String, Object> summary = computeStep6SummaryStats(enrichedList, sessionId);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("stage", "MASTER_COMPARISON_GENERATED");
        result.putAll(summary);
        result.put("validationSummary", summary);
        result.put("rows", enrichedList);
        result.put("message", String.format("Master Data comparison complete. %d records processed (%d valid, %d new, %d mismatches).", enrichedList.size(), summary.get("validCount"), summary.get("newCustomersCount"), summary.get("mismatchCount")));
        return result;
    }

    private boolean isMissingField(Object v) {
        if (v == null) return true;
        String s = v.toString().trim();
        return s.isEmpty() || "—".equals(s) || "null".equalsIgnoreCase(s);
    }

    public Map<String, Object> computeStep6SummaryStats(List<Map<String, Object>> rows) {
        return computeStep6SummaryStats(rows, null);
    }

    public Map<String, Object> computeStep6SummaryStats(List<Map<String, Object>> rows, Long sessionId) {
        int validCount = 0;
        int errorCount = 0;
        int warningCount = 0;
        int duplicateCount = 0;
        int multiplePaymentCount = 0;
        int newCustomersCount = 0;
        int existingCustomersCount = 0;
        int missingDetailsCount = 0;
        int nameMismatchCount = 0;
        int unitRateMismatchCount = 0;
        int netTypeMismatchCount = 0;
        int noBillingDataCount = 0;
        int agreementExpiredCount = 0;
        int agreementExpiringSoonCount = 0;
        int matchedCount = 0;
        int mismatchCount = 0;
        int notFoundCount = 0;
        int masterOnlyCount = 0;
        int rejectedCount = 0;

        Set<String> uniqueAccountNos = new HashSet<>();

        // Resolve reference billing month date for agreement expiry
        LocalDate refDate = LocalDate.now();
        for (Map<String, Object> r : rows) {
            String currDateStr = strVal(r.get("currReadingDate"));
            if (!currDateStr.isEmpty() && !"—".equals(currDateStr)) {
                LocalDate parsed = safeParseDate(currDateStr);
                if (parsed != null) {
                    refDate = parsed;
                    break;
                }
            }
        }
        LocalDate monthStart = refDate.withDayOfMonth(1);
        LocalDate monthEnd = refDate.withDayOfMonth(refDate.lengthOfMonth());

        for (Map<String, Object> r : rows) {
            String acc = strVal(r.get("accountNo")).trim();
            if (!acc.isEmpty() && !"—".equals(acc)) {
                uniqueAccountNos.add(acc);
            }

            boolean isMasterFound = Boolean.TRUE.equals(r.get("masterDataFound"));
            boolean isNewCust = !isMasterFound || Boolean.TRUE.equals(r.get("isNewCustomer"));
            boolean isPaymentHold = Boolean.TRUE.equals(r.get("paymentHold"));
            boolean isNoBill = Boolean.TRUE.equals(r.get("masterOnly")) || Boolean.TRUE.equals(r.get("noBillingData"));
            
            boolean isPaymentMismatch = false;
            Object pMap = r.get("mergedPayment");
            if (pMap instanceof Map) {
                isPaymentMismatch = Boolean.TRUE.equals(((Map<?, ?>) pMap).get("mismatch"));
            }
            
            boolean isRejected = "REJECTED".equalsIgnoreCase(strVal(r.get("status"))) || Boolean.TRUE.equals(r.get("rejected"));
            boolean isOutstanding = (isNewCust || isPaymentHold || isNoBill || isPaymentMismatch) && !isRejected;
            boolean isMultiPayment = Boolean.TRUE.equals(r.get("isMultiplePayment")) || "MULTIPLE_PAYMENT".equalsIgnoreCase(strVal(r.get("status")));
            boolean isDup = !isMultiPayment && (Boolean.TRUE.equals(r.get("isDuplicateEntry")) || "DUPLICATE".equalsIgnoreCase(strVal(r.get("status"))) || Boolean.TRUE.equals(r.get("hasDuplicateSources")));

            boolean isNameMismatch = "MISMATCH".equals(r.get("nameMatch"));
            boolean isUnitRateMismatch = "MISMATCH".equals(r.get("unitRateMatch"));
            boolean isNetTypeMismatch = "MISMATCH".equals(r.get("netTypeMatch"));

            // Agreement Expiry Check (Agreement Date + 7 years)
            String agrDateStr = strVal(r.get("agreementDate"));
            String agrStatus = "ACTIVE";
            if (!agrDateStr.isEmpty() && !"—".equals(agrDateStr)) {
                LocalDate agrDate = safeParseDate(agrDateStr);
                if (agrDate != null) {
                    LocalDate expDate = agrDate.plusYears(7);
                    if (expDate.isBefore(monthStart)) {
                        agrStatus = "EXPIRED";
                    } else if (expDate.isBefore(monthStart.plusMonths(2))) {
                        agrStatus = "EXPIRING_SOON";
                    }
                }
            }
            r.put("agreementStatus", agrStatus);

            // Missing Required Details Check (Mandatory profile fields)
            boolean hasMissingDetails = isMissingField(r.get("accountNo"))
                    || isMissingField(r.get("customerName"))
                    || isMissingField(r.get("customerAddress"))
                    || isMissingField(r.get("mobileNo"))
                    || isMissingField(r.get("agreementDate"))
                    || r.get("panelCapacity") == null
                    || isMissingField(r.get("bankCode"))
                    || isMissingField(r.get("branchCode"))
                    || isMissingField(r.get("bankAccountNo"))
                    || isMissingField(r.get("refNo"))
                    || (isMissingField(r.get("solarType")) && isMissingField(r.get("ngenNetType")) && isMissingField(r.get("npayNetType")))
                    || (r.get("unitRate") == null && r.get("mainUnitRate") == null && r.get("masterUnitRate") == null);

            r.put("hasMissingDetails", hasMissingDetails);

            if (isNewCust) newCustomersCount++;
            else existingCustomersCount++;

            if (isOutstanding) {
                noBillingDataCount++;
            }
            if (isNoBill) {
                masterOnlyCount++;
            }
            if (isDup) duplicateCount++;
            if (isNameMismatch) nameMismatchCount++;
            if (isUnitRateMismatch) unitRateMismatchCount++;
            if (isNetTypeMismatch) netTypeMismatchCount++;
            if (hasMissingDetails) missingDetailsCount++;
            if ("EXPIRED".equals(agrStatus)) agreementExpiredCount++;
            if ("EXPIRING_SOON".equals(agrStatus)) agreementExpiringSoonCount++;

            if (isMasterFound) matchedCount++;
            else notFoundCount++;

            if (isNameMismatch || isUnitRateMismatch || isNetTypeMismatch) mismatchCount++;

            // Primary status classification (1 status per row)
            List<?> errs = r.get("errors") instanceof List ? (List<?>) r.get("errors") : Collections.emptyList();
            List<?> warns = r.get("warnings") instanceof List ? (List<?>) r.get("warnings") : Collections.emptyList();

            String primaryStatus;
            if (isDup) {
                primaryStatus = "DUPLICATE";
            } else if (Boolean.TRUE.equals(r.get("rejected")) || "REJECTED".equalsIgnoreCase(strVal(r.get("status")))) {
                primaryStatus = "REJECTED";
            } else if (!errs.isEmpty()) {
                primaryStatus = "ERROR";
            } else if (isNameMismatch || isUnitRateMismatch || isNetTypeMismatch) {
                primaryStatus = "WARNING";
            } else {
                boolean hasOtherWarnings = false;
                for (Object w : warns) {
                    if (w != null && !w.toString().contains("No matching Main Data Set")) {
                        hasOtherWarnings = true;
                        break;
                    }
                }
                if (hasOtherWarnings) {
                    primaryStatus = "WARNING";
                } else if (isNoBill) {
                    primaryStatus = "VALID";
                } else if (!warns.isEmpty()) {
                    primaryStatus = "WARNING";
                } else if (isMultiPayment) {
                    primaryStatus = "MULTIPLE_PAYMENT";
                } else {
                    primaryStatus = "VALID";
                }
            }

            r.put("status", primaryStatus);

            if ("VALID".equals(primaryStatus) || "MULTIPLE_PAYMENT".equals(primaryStatus)) {
                if (!isOutstanding) {
                    validCount++;
                }
            }
            else if ("ERROR".equals(primaryStatus)) errorCount++;
            else if ("WARNING".equals(primaryStatus)) warningCount++;
            else if ("REJECTED".equals(primaryStatus)) rejectedCount++;

            if (isMultiPayment) {
                multiplePaymentCount++;
            }
        }

        int totalActive = Math.max(0, rows.size() - rejectedCount);

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("totalRecords", totalActive);
        m.put("uniqueCustomers", uniqueAccountNos.size());
        m.put("validCount", validCount);
        m.put("errorCount", errorCount);
        m.put("warningCount", warningCount);
        m.put("duplicateCount", duplicateCount);
        m.put("multiplePaymentCount", multiplePaymentCount);
        m.put("newCustomersCount", newCustomersCount);
        m.put("existingCustomersCount", existingCustomersCount);
        m.put("missingDetailsCount", missingDetailsCount);
        m.put("nameMismatchCount", nameMismatchCount);
        m.put("unitRateMismatchCount", unitRateMismatchCount);
        m.put("netTypeMismatchCount", netTypeMismatchCount);
        m.put("noBillingDataCount", noBillingDataCount);
        m.put("agreementExpiredCount", agreementExpiredCount);
        m.put("agreementExpiringSoonCount", agreementExpiringSoonCount);
        m.put("matchedCount", matchedCount);
        m.put("mismatchCount", mismatchCount);
        m.put("notFoundCount", notFoundCount);
        m.put("masterOnlyCount", masterOnlyCount);
        m.put("rejectedCount", rejectedCount);

        return m;
    }

    /**
     * Approves one or more Name Mismatch records in Step 6 (single or bulk). The reviewer confirms
     * that the flagged NPAY / Master Data names refer to the same customer. Approved accounts are
     * remembered for the session so the same mismatch is not re-flagged on later comparisons, the
     * matching cached rows are flipped from a name MISMATCH to MATCH (removing them from the review
     * list and restoring them to Valid), and an audit record of who approved and when is kept.
     *
     * No comparison, merge, duplicate handling or import/approval logic is changed — only the
     * name-review state of the affected rows is updated.
     */
    @Transactional
    public Map<String, Object> approveNameMismatch(Long sessionId, String username, List<String> accountNos) {
        sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        Set<String> approvedSet = new HashSet<>();
        if (accountNos != null) {
            for (String a : accountNos) {
                if (a != null && !a.trim().isEmpty()) approvedSet.add(a.trim());
            }
        }

        // Persist the approvals so the same name mismatch is not re-validated on later comparisons.
        NAME_APPROVED_CACHE.computeIfAbsent(sessionId, k -> new HashSet<>()).addAll(approvedSet);

        // Patch the cached Step 6 dataset: mark each matching row's name check as approved / valid.
        List<Map<String, Object>> dataset = getMainDataset(sessionId);
        List<String> approvedAccounts = new ArrayList<>();
        for (Map<String, Object> row : dataset) {
            Object accObj = row.get("accountNo");
            String acc = accObj != null ? accObj.toString().trim() : null;
            if (acc != null && approvedSet.contains(acc) && "MISMATCH".equals(row.get("nameMatch"))) {
                row.put("nameMatch", "MATCH");
                row.put("nameApproved", true);
                approvedAccounts.add(acc);
            }
        }
        MAIN_DATA_CACHE.put(sessionId, dataset);

        auditLogService.log("NAME_MISMATCH_APPROVED",
                String.format("%s approved %d name mismatch record(s) for session %d at %s. Accounts: %s",
                        username, approvedAccounts.size(), sessionId,
                        java.time.LocalDateTime.now(), String.join(", ", approvedAccounts)));

        Map<String, Object> summary = computeStep6SummaryStats(dataset, sessionId);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("approvedCount", approvedAccounts.size());
        result.put("approvedAccounts", approvedAccounts);
        result.putAll(summary);
        result.put("validationSummary", summary);
        result.put("rows", dataset);
        return result;
    }

    /**
     * Approves one or more Unit Rate Mismatch records in Step 6 (single or bulk). The reviewer
     * confirms the difference between the approved Master Data Unit Rate and the Main Data Set
     * (NGEN) Unit Rate is acceptable. The exact approved rate pair is remembered for the session
     * so the record is not re-flagged unless either Unit Rate value later changes; the matching
     * cached rows are flipped from a Unit Rate MISMATCH to MATCH (removing them from the review
     * list and restoring them to Valid), and an audit record of who approved and when is kept.
     *
     * No comparison, merge, duplicate handling or import/approval logic is changed — only the
     * unit-rate-review state of the affected rows is updated.
     */
    @Transactional
    public Map<String, Object> approveUnitRateMismatch(Long sessionId, String username, List<String> accountNos) {
        sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        Set<String> approvedSet = new HashSet<>();
        if (accountNos != null) {
            for (String a : accountNos) {
                if (a != null && !a.trim().isEmpty()) approvedSet.add(a.trim());
            }
        }

        Map<String, String> approvedSigs = UNIT_RATE_APPROVED_CACHE.computeIfAbsent(sessionId, k -> new HashMap<>());

        // Patch the cached Step 6 dataset: mark each matching row's unit rate check as approved / valid.
        List<Map<String, Object>> dataset = getMainDataset(sessionId);
        List<String> approvedAccounts = new ArrayList<>();
        for (Map<String, Object> row : dataset) {
            Object accObj = row.get("accountNo");
            String acc = accObj != null ? accObj.toString().trim() : null;
            if (acc != null && approvedSet.contains(acc) && "MISMATCH".equals(row.get("unitRateMatch"))) {
                Object mObj = row.get("masterUnitRate");
                Object nObj = row.get("mainUnitRate");
                Double m = mObj instanceof Number ? ((Number) mObj).doubleValue() : null;
                Double n = nObj instanceof Number ? ((Number) nObj).doubleValue() : null;
                // Remember the exact rate pair that was approved so the record is only re-flagged
                // if either Unit Rate later changes (its signature would no longer match).
                approvedSigs.put(acc, formatUnitRate(m) + "|" + formatUnitRate(n));
                row.put("unitRateMatch", "MATCH");
                row.put("unitRateApproved", true);
                approvedAccounts.add(acc);
            }
        }
        MAIN_DATA_CACHE.put(sessionId, dataset);

        auditLogService.log("UNIT_RATE_MISMATCH_APPROVED",
                String.format("%s approved %d unit rate mismatch record(s) for session %d at %s. Accounts: %s",
                        username, approvedAccounts.size(), sessionId,
                        java.time.LocalDateTime.now(), String.join(", ", approvedAccounts)));

        Map<String, Object> summary = computeStep6SummaryStats(dataset, sessionId);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("approvedCount", approvedAccounts.size());
        result.put("approvedAccounts", approvedAccounts);
        result.putAll(summary);
        result.put("validationSummary", summary);
        result.put("rows", dataset);
        return result;
    }

    /**
     * Approves one or more Net Type Mismatch records in Step 6 (single or bulk). The reviewer
     * confirms the difference between the Master Data Net Type and the Main Data Set Net Type is
     * acceptable. The exact approved normalized pair is remembered for the session so the record is
     * not re-flagged unless a Net Type value later changes such that the normalized signature
     * differs; the matching cached rows are flipped from a Net Type MISMATCH to MATCH (removing
     * them from the review list and restoring them to Valid), and an audit record of who approved
     * and when is kept.
     *
     * No normalization, comparison, merge, duplicate handling or import/approval logic is changed
     * — only the net-type-review state of the affected rows is updated.
     */
    @Transactional
    public Map<String, Object> approveNetTypeMismatch(Long sessionId, String username, List<String> accountNos) {
        sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        Set<String> approvedSet = new HashSet<>();
        if (accountNos != null) {
            for (String a : accountNos) {
                if (a != null && !a.trim().isEmpty()) approvedSet.add(a.trim());
            }
        }

        Map<String, String> approvedSigs = NET_TYPE_APPROVED_CACHE.computeIfAbsent(sessionId, k -> new HashMap<>());

        // Patch the cached Step 6 dataset: mark each matching row's net type check as approved / valid.
        List<Map<String, Object>> dataset = getMainDataset(sessionId);
        List<String> approvedAccounts = new ArrayList<>();
        for (Map<String, Object> row : dataset) {
            Object accObj = row.get("accountNo");
            String acc = accObj != null ? accObj.toString().trim() : null;
            if (acc != null && approvedSet.contains(acc) && "MISMATCH".equals(row.get("netTypeMatch"))) {
                String normMaster = ExcelValidationService.normalizeSolarType(
                        row.get("masterNetType") != null ? row.get("masterNetType").toString() : null);
                String normMain = ExcelValidationService.normalizeSolarType(
                        row.get("mainNetType") != null ? row.get("mainNetType").toString() : null);
                // Remember the exact normalized pair that was approved so the record is only
                // re-flagged if a Net Type later changes (its normalized signature would differ).
                approvedSigs.put(acc, normMaster + "|" + normMain);
                row.put("netTypeMatch", "MATCH");
                row.put("netTypeApproved", true);
                approvedAccounts.add(acc);
            }
        }
        MAIN_DATA_CACHE.put(sessionId, dataset);

        auditLogService.log("NET_TYPE_MISMATCH_APPROVED",
                String.format("%s approved %d net type mismatch record(s) for session %d at %s. Accounts: %s",
                        username, approvedAccounts.size(), sessionId,
                        java.time.LocalDateTime.now(), String.join(", ", approvedAccounts)));

        Map<String, Object> summary = computeStep6SummaryStats(dataset, sessionId);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("approvedCount", approvedAccounts.size());
        result.put("approvedAccounts", approvedAccounts);
        result.putAll(summary);
        result.put("validationSummary", summary);
        result.put("rows", dataset);
        return result;
    }

    /**
     * Edits the single mismatched field of one Step 6 review record and immediately revalidates only
     * that record by re-running the SAME comparison used elsewhere (namesMatch for Name, epsilon
     * tolerance for Unit Rate, normalizeSolarType equality for Net Type). No comparison, validation,
     * merge, duplicate or approval logic is changed — the existing helpers are simply reused on the
     * edited value. Supported field values: "name", "unitRate", "netType".
     *
     * If the edit resolves the mismatch the corresponding *Match flag flips to MATCH (the record
     * leaves the review list and counts as Valid); otherwise it stays MISMATCH. An audit record of
     * the old value, new value, who edited and when is kept in all cases.
     */
    @Transactional
    public Map<String, Object> editMismatchField(Long sessionId, String username, String accountNo,
                                                 String field, String newValue) {
        sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));
        if (accountNo == null || accountNo.trim().isEmpty()) {
            throw new IllegalArgumentException("Account No is required.");
        }
        if (field == null || field.trim().isEmpty()) {
            throw new IllegalArgumentException("Field is required.");
        }
        String acctKey = accountNo.trim();
        String fld = field.trim();

        List<Map<String, Object>> dataset = getMainDataset(sessionId);
        Map<String, Object> target = null;
        for (Map<String, Object> row : dataset) {
            Object accObj = row.get("accountNo");
            String acc = accObj != null ? accObj.toString().trim() : null;
            if (acctKey.equals(acc)) { target = row; break; }
        }
        if (target == null) {
            throw new IllegalArgumentException("Record not found for Account No: " + accountNo);
        }

        String oldValue;
        boolean resolved;
        String flagKey;
        String auditAction;

        switch (fld) {
            case "name": {
                String newMasterName = null;
                String newUploadedName = null;
                if (newValue != null && newValue.contains("|")) {
                    String[] parts = newValue.split("\\|", -1);
                    if (parts.length > 0) newMasterName = parts[0].trim();
                    if (parts.length > 1) newUploadedName = parts[1].trim();
                } else {
                    newUploadedName = newValue;
                }

                Object oldMaster = target.get("masterName");
                Object oldMain = target.get("npayName");
                oldValue = "master: " + (oldMaster != null ? oldMaster : "") + ", main: " + (oldMain != null ? oldMain : "");

                if (newMasterName != null) {
                    target.put("masterName", newMasterName);
                    target.put("customerName", newMasterName);
                    
                    // Also update the master data in MASTER_DATA_CACHE!
                    List<Map<String, Object>> masterStaged = loadMasterDataFromStaging(sessionId);
                    for (Map<String, Object> mc : masterStaged) {
                        String acc = mc.get("accountNo") != null ? mc.get("accountNo").toString().trim() : null;
                        if (acctKey.equals(acc)) {
                            mc.put("customerName", newMasterName);
                            break;
                        }
                    }
                    MASTER_DATA_CACHE.put(sessionId, masterStaged);
                }

                if (newUploadedName != null) {
                    target.put("npayName", newUploadedName);
                }

                String currentMaster = target.get("masterName") != null ? target.get("masterName").toString() : "";
                String currentUploaded = target.get("npayName") != null ? target.get("npayName").toString() : "";

                boolean match = !currentMaster.isEmpty() && !"—".equals(currentMaster)
                        && !currentUploaded.isEmpty()
                        && namesMatch(currentMaster, currentUploaded);

                target.put("nameMatch", match ? "MATCH" : "MISMATCH");
                resolved = match;
                flagKey = "nameMatch";
                auditAction = "NAME_MISMATCH_EDITED";
                break;
            }
            case "bothUnitRates":
            case "unitRates":
            case "unitRate":
            case "masterUnitRate": {
                Object oldMaster = target.get("masterUnitRate");
                Object oldMain = target.get("mainUnitRate");
                oldValue = "master: " + (oldMaster != null ? oldMaster : "") + ", main: " + (oldMain != null ? oldMain : "");

                String[] parts = newValue != null ? newValue.split("\\|", -1) : new String[0];
                if (parts.length > 1) {
                    Double newMaster = !parts[0].trim().isEmpty() ? parseDouble(parts[0]) : null;
                    Double newMain = !parts[1].trim().isEmpty() ? parseDouble(parts[1]) : null;
                    if (!parts[0].trim().isEmpty()) {
                        target.put("masterUnitRate", newMaster);
                        target.put("unitRate", newMaster);
                    }
                    if (!parts[1].trim().isEmpty()) {
                        target.put("mainUnitRate", newMain);
                        target.put("ngenUnitRate", newMain);
                    }
                } else if ("masterUnitRate".equals(fld)) {
                    Double newMaster = parseDouble(newValue);
                    target.put("masterUnitRate", newMaster);
                    target.put("unitRate", newMaster);
                } else if ("unitRate".equals(fld)) {
                    Double newMain = parseDouble(newValue);
                    target.put("mainUnitRate", newMain);
                    target.put("ngenUnitRate", newMain);
                } else {
                    Double newRate = parseDouble(newValue);
                    if (newRate != null) {
                        target.put("masterUnitRate", newRate);
                        target.put("unitRate", newRate);
                        target.put("mainUnitRate", newRate);
                        target.put("ngenUnitRate", newRate);
                    }
                }

                Double finalMaster = parseDouble(target.get("masterUnitRate"));
                Double finalMain = parseDouble(target.get("mainUnitRate"));

                if (finalMaster != null && finalMain != null) {
                    boolean match = Math.abs(finalMaster - finalMain) <= 1e-6;
                    target.put("unitRateMatch", match ? "MATCH" : "MISMATCH");
                    resolved = match;
                } else {
                    target.put("unitRateMatch", "MATCH");
                    resolved = true;
                }
                flagKey = "unitRateMatch";
                auditAction = "UNIT_RATE_MISMATCH_EDITED";
                break;
            }
            case "bothNetTypes":
            case "netTypes":
            case "masterNetType":
            case "netType": {
                Object oldMaster = target.get("masterNetType");
                Object oldMain = target.get("mainNetType");
                oldValue = "master: " + (oldMaster != null ? oldMaster : "") + ", main: " + (oldMain != null ? oldMain : "");

                String newMasterNet = null;
                String newMainNet = null;

                if (newValue != null && newValue.contains("|")) {
                    String[] parts = newValue.split("\\|", -1);
                    if (parts.length > 0 && !parts[0].trim().isEmpty()) newMasterNet = parts[0].trim();
                    if (parts.length > 1 && !parts[1].trim().isEmpty()) newMainNet = parts[1].trim();
                } else if ("masterNetType".equals(fld)) {
                    if (newValue != null && !newValue.trim().isEmpty()) newMasterNet = newValue.trim();
                } else {
                    if (newValue != null && !newValue.trim().isEmpty()) newMainNet = newValue.trim();
                }

                if (newMasterNet != null) {
                    target.put("masterNetType", newMasterNet);
                    target.put("solarType", newMasterNet);

                    // Also update the master data in MASTER_DATA_CACHE!
                    List<Map<String, Object>> masterStaged = loadMasterDataFromStaging(sessionId);
                    for (Map<String, Object> mc : masterStaged) {
                        String acc = mc.get("accountNo") != null ? mc.get("accountNo").toString().trim() : null;
                        if (acctKey.equals(acc)) {
                            mc.put("solarType", newMasterNet);
                            break;
                        }
                    }
                    MASTER_DATA_CACHE.put(sessionId, masterStaged);
                }

                if (newMainNet != null) {
                    target.put("mainNetType", newMainNet);
                    target.put("ngenNetType", newMainNet);
                    target.put("npayNetType", newMainNet);
                }

                String currentMaster = target.get("masterNetType") != null ? target.get("masterNetType").toString() : null;
                String currentMain = target.get("mainNetType") != null ? target.get("mainNetType").toString() : null;

                if (currentMaster != null && currentMain != null) {
                    String normMaster = ExcelValidationService.normalizeSolarType(currentMaster);
                    String normMain = ExcelValidationService.normalizeSolarType(currentMain);
                    boolean match = normMaster != null && normMain != null && normMaster.equals(normMain);
                    target.put("netTypeMatch", match ? "MATCH" : "MISMATCH");
                    resolved = match;
                } else {
                    target.put("netTypeMatch", "MATCH");
                    resolved = true;
                }
                flagKey = "netTypeMatch";
                auditAction = "NET_TYPE_MISMATCH_EDITED";
                break;
            }
            default:
                throw new IllegalArgumentException("Unsupported field for edit: " + field);
        }

        MAIN_DATA_CACHE.put(sessionId, dataset);

        auditLogService.log(auditAction,
                String.format("%s edited %s for account %s in session %d at %s. Old value: '%s', New value: '%s'. Result: %s",
                        username, fld, acctKey, sessionId, java.time.LocalDateTime.now(),
                        oldValue, newValue, resolved ? "RESOLVED (Valid)" : "STILL MISMATCH"));

        Map<String, Object> summary = computeStep6SummaryStats(dataset, sessionId);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("accountNo", acctKey);
        result.put("field", fld);
        result.put("oldValue", oldValue);
        result.put("newValue", newValue);
        result.put("resolved", resolved);
        result.put("flag", target.get(flagKey));
        result.put("row", target);
        result.putAll(summary);
        result.put("validationSummary", summary);
        result.put("rows", dataset);
        return result;
    }

    /** Extracts a trimmed Ref No sort key; treats null / blank / "—" as absent. */
    private static String refNoSortKey(Map<String, Object> row) {
        Object v = row.get("refNo");
        if (v == null) return "";
        String s = v.toString().trim();
        return "—".equals(s) ? "" : s;
    }

    /**
     * Natural (human) ordering so numeric segments sort by value, keeping Ref Nos
     * such as 462-0001 … 462-0539 in true ascending order regardless of digit
     * width. Non-numeric segments compare case-insensitively.
     */
    private static int naturalCompare(String a, String b) {
        int i = 0, j = 0, la = a.length(), lb = b.length();
        while (i < la && j < lb) {
            char ca = a.charAt(i);
            char cb = b.charAt(j);
            if (Character.isDigit(ca) && Character.isDigit(cb)) {
                int si = i, sj = j;
                while (i < la && Character.isDigit(a.charAt(i))) i++;
                while (j < lb && Character.isDigit(b.charAt(j))) j++;
                String na = a.substring(si, i).replaceFirst("^0+(?=\\d)", "");
                String nb = b.substring(sj, j).replaceFirst("^0+(?=\\d)", "");
                if (na.length() != nb.length()) return na.length() - nb.length();
                int cmp = na.compareTo(nb);
                if (cmp != 0) return cmp;
            } else {
                int cmp = Character.toLowerCase(ca) - Character.toLowerCase(cb);
                if (cmp != 0) return cmp;
                i++; j++;
            }
        }
        return (la - i) - (lb - j);
    }

    /** Common honorific / title tokens stripped before comparing names. */
    private static final java.util.Set<String> NAME_TITLES = new java.util.HashSet<>(java.util.Arrays.asList(
            "MR", "MRS", "MS", "MISS", "DR", "REV", "PROF", "MDM", "MADAM", "MASTER", "MESSRS", "SIR", "HON"));

    /**
     * Splits a name into normalized uppercase tokens for comparison:
     *   • upper-cases (case-insensitive),
     *   • treats '.', ',', '-', '(', ')' and any non-alphanumeric char as a separator,
     *   • trims and collapses spaces,
     *   • drops common honorific titles (Mr, Mrs, Dr, Rev, …).
     * e.g. "DR.N. PRATHEESH" -> [N, PRATHEESH]; "A.L.H.Sahabdeen" -> [A, L, H, SAHABDEEN].
     */
    private static java.util.List<String> nameTokens(String s) {
        java.util.List<String> out = new java.util.ArrayList<>();
        if (s == null) return out;
        String n = s.toUpperCase().replaceAll("[^A-Z0-9]", " ").trim();
        if (n.isEmpty()) return out;
        for (String tok : n.split("\\s+")) {
            if (tok.isEmpty() || NAME_TITLES.contains(tok)) continue;
            out.add(tok);
        }
        return out;
    }

    /** True when two significant (multi-letter) name words are close enough to be the same. */
    private static boolean wordsSimilar(String a, String b) {
        if (a.equals(b)) return true;
        int minLen = Math.min(a.length(), b.length());
        // one word is a prefix/suffix of the other (e.g. SAHABDEE ↔ SAHABDEEN, SOTHY ↔ ...SOTHY)
        if (minLen >= 4 && (a.startsWith(b) || b.startsWith(a) || a.endsWith(b) || b.endsWith(a))) return true;
        // minor spelling variants (e.g. SANTHAKUMAR ↔ SHANTHAKUMAR, RAVISHANKAR ↔ RAVISHANGER)
        if (minLen >= 5 && levenshtein(a, b) <= Math.max(2, minLen / 4)) return true;
        return false;
    }

    /**
     * Tolerant person/business name comparison used by Step 6. Two names are considered the same
     * person when they share at least one significant (multi-letter) word after normalization,
     * tolerating reordering, initials vs expanded names, abbreviations and minor spelling variants.
     * Returns false only when the names clearly refer to different people.
     */
    public static boolean namesMatch(String masterName, String npayName) {
        java.util.List<String> ta = nameTokens(masterName);
        java.util.List<String> tb = nameTokens(npayName);
        java.util.List<String> wa = new java.util.ArrayList<>();
        java.util.List<String> wb = new java.util.ArrayList<>();
        for (String t : ta) if (t.length() >= 2) wa.add(t);
        for (String t : tb) if (t.length() >= 2) wb.add(t);
        // If either side is only initials, fall back to comparing the full token sets.
        if (wa.isEmpty() || wb.isEmpty()) {
            return new java.util.HashSet<>(ta).equals(new java.util.HashSet<>(tb));
        }
        for (String a : wa)
            for (String b : wb)
                if (wordsSimilar(a, b)) return true;
        return false;
    }

    /** Standard Levenshtein edit distance (two-row DP). */
    private static int levenshtein(String a, String b) {
        int[] prev = new int[b.length() + 1];
        int[] cur = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            cur[0] = i;
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(Math.min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
            }
            int[] tmp = prev; prev = cur; cur = tmp;
        }
        return prev[b.length()];
    }

    @Transactional
    public Map<String, Object> approveMasterComparison(Long sessionId, String username,
                                                      Map<String, Map<String, Object>> corrections) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        if (!"MASTER_COMPARISON_GENERATED".equals(session.getStage()) && !"MASTER_COMPARISON_APPROVED".equals(session.getStage())) {
            throw new IllegalStateException("Master Data comparison must be generated first. Current stage: " + session.getStage());
        }

        List<Map<String, Object>> mainDataset = getMainDataset(sessionId);
        if (mainDataset.isEmpty()) {
            throw new IllegalStateException("No comparison data found.");
        }

        // Apply corrections
        List<Map<String, Object>> correctedDataset = new ArrayList<>();
        for (Map<String, Object> row : mainDataset) {
            String accountNo = (String) row.get("accountNo");
            String rowNumStr = String.valueOf(row.get("rowNum"));

            Map<String, Object> corr = null;
            if (corrections != null) {
                if (corrections.containsKey(rowNumStr)) {
                    corr = corrections.get(rowNumStr);
                } else if (accountNo != null && corrections.containsKey(accountNo)) {
                    corr = corrections.get(accountNo);
                }
            }

            if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                Map<String, Object> finalRow = new LinkedHashMap<>(row);
                finalRow.put("deleted", true);
                correctedDataset.add(finalRow);
                continue;
            }

            Map<String, Object> finalRow = new LinkedHashMap<>(row);
            if (corr != null) {
                finalRow.putAll(corr);
            }
            correctedDataset.add(finalRow);
        }

        MAIN_DATA_CACHE.put(sessionId, correctedDataset);
        session.setMasterComparisonApproved(true);
        session.setStage("MASTER_COMPARISON_APPROVED");
        sessionRepository.save(session);

        auditLogService.log("MASTER_COMPARISON_APPROVED",
                String.format("Master Data comparison approved by %s for session %d.", username, sessionId));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("stage", "MASTER_COMPARISON_APPROVED");
        result.put("message", "Master Data comparison approved. Ready to finalize.");
        return result;
    }

    private void revalidateMergedRow(Map<String, Object> row) {
        // Duplicate-entry rows are single-source review-only records — revalidate them lightly
        // (rebuild merged display, keep status DUPLICATE) without cross-file missing-value checks.
        if (Boolean.TRUE.equals(row.get("isDuplicateEntry"))) {
            revalidateDuplicateEntryRow(row);
            return;
        }
        List<String> errors = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        List<String> missingFields = new ArrayList<>();
        List<String> mismatchFields = new ArrayList<>();

        String accountNo = (String) row.get("accountNo");
        boolean hasCeb = Boolean.TRUE.equals(row.get("hasCeb"));
        boolean hasNgen = Boolean.TRUE.equals(row.get("hasNgen"));
        boolean hasNpay = Boolean.TRUE.equals(row.get("hasNpay"));

        String prevReadingDate = (String) row.get("prevReadingDate");
        String currReadingDate = (String) row.get("currReadingDate");

        Double kwhImport = parseDouble(row.get("kwhImport"));
        Double kwhExport = parseDouble(row.get("kwhExport"));
        Double kwhSales = parseDouble(row.get("kwhSales"));
        Double ngenUnitRate = parseDouble(row.get("ngenUnitRate"));
        Double ngenSalesAmount = parseDouble(row.get("salesAmount"));

        Double npayEnergyPurchase = parseDouble(row.get("npayEnergyPurchase"));
        Double npayBillSetOff = parseDouble(row.get("npayBillSetOff"));
        Double npayRetentionMoney = parseDouble(row.get("npayRetentionMoney"));
        Double npayPayment = parseDouble(row.get("npayPayment"));
        String npayNetType = (String) row.get("npayNetType");
        String npayName = (String) row.get("npayName");

        // Recover NGEN salesAmount if it was mistakenly placed into kwhSales (due to NGEN column labeled "kWh Sales")
        if ((ngenSalesAmount == null || ngenSalesAmount == 0.0) && kwhSales != null && kwhSales > 0) {
            if ((npayEnergyPurchase != null && Math.abs(kwhSales - npayEnergyPurchase) <= 0.05)
                    || (kwhExport != null && kwhSales > kwhExport)) {
                ngenSalesAmount = kwhSales;
                if (kwhExport != null && kwhImport != null && kwhExport > kwhImport) {
                    kwhSales = kwhExport - kwhImport;
                } else if (kwhExport != null && kwhExport > 0) {
                    kwhSales = kwhExport;
                } else if (ngenUnitRate != null && ngenUnitRate > 0) {
                    kwhSales = Math.round((ngenSalesAmount / ngenUnitRate) * 100.0) / 100.0;
                }
                row.put("salesAmount", ngenSalesAmount);
                row.put("kwhSales", kwhSales);
            }
        }

        if (kwhSales == null) {
            if (kwhExport != null && kwhImport != null && kwhExport > kwhImport) {
                kwhSales = kwhExport - kwhImport;
            } else if (kwhExport != null && kwhExport > 0) {
                kwhSales = kwhExport;
            } else if (ngenSalesAmount != null && ngenUnitRate != null && ngenUnitRate > 0) {
                kwhSales = Math.round((ngenSalesAmount / ngenUnitRate) * 100.0) / 100.0;
            }
            row.put("kwhSales", kwhSales);
        }

        if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && ngenSalesAmount != null && ngenSalesAmount > 0 && kwhSales != null && kwhSales > 0) {
            ngenUnitRate = Math.round((ngenSalesAmount / kwhSales) * 100.0) / 100.0;
        }
        if ((ngenUnitRate == null || ngenUnitRate <= 0.0) && accountNo != null && !accountNo.trim().isEmpty()) {
            try {
                Optional<Customer> custOpt = customerRepository.findById(accountNo.trim());
                if (custOpt.isPresent() && custOpt.get().getUnitRate() != null && custOpt.get().getUnitRate() > 0) {
                    ngenUnitRate = custOpt.get().getUnitRate();
                }
            } catch (Exception ignored) {}
        }
        row.put("ngenUnitRate", ngenUnitRate);
        Double ngenBillSetOff = parseDouble(row.get("ngenBillSetOff"));
        Double ngenRetentionMoney = parseDouble(row.get("ngenRetentionMoney"));
        Double ngenPaymentSettled = parseDouble(row.get("paymentSettled"));
        String ngenNetType = (String) row.get("ngenNetType");

        int ngc = row.get("ngenSourceCount") != null ? ((Number) row.get("ngenSourceCount")).intValue() : (hasNgen ? 1 : 0);
        int npc = row.get("npaySourceCount") != null ? ((Number) row.get("npaySourceCount")).intValue() : (hasNpay ? 1 : 0);

        // Rebuild merged equivalent fields (NGEN vs NPAY)
        Map<String, Object> mergedNetType = buildMergedType(ngenNetType, npayNetType);
        Map<String, Object> mergedEnergyPurchase = buildMergedNum(ngenSalesAmount, npayEnergyPurchase, hasNgen, hasNpay);
        Map<String, Object> mergedBillSetOff = buildMergedNum(ngenBillSetOff, npayBillSetOff, hasNgen, hasNpay);
        Map<String, Object> mergedRetentionMoney = buildMergedNum(ngenRetentionMoney, npayRetentionMoney, hasNgen, hasNpay);
        Map<String, Object> mergedPayment = buildMergedNum(ngenPaymentSettled, npayPayment, hasNgen, hasNpay);
        row.put("mergedNetType", mergedNetType);
        row.put("mergedEnergyPurchase", mergedEnergyPurchase);
        row.put("mergedBillSetOff", mergedBillSetOff);
        row.put("mergedRetentionMoney", mergedRetentionMoney);
        row.put("mergedPayment", mergedPayment);

        row.put("unitRate", ngenUnitRate);
        row.put("energyPurchase", effectiveNum(hasNpay, npayEnergyPurchase, ngenSalesAmount));
        row.put("billSetOff", effectiveNum(hasNpay, npayBillSetOff, ngenBillSetOff));
        row.put("retentionMoney", effectiveNum(hasNpay, npayRetentionMoney, ngenRetentionMoney));
        row.put("payment", effectiveNum(hasNpay, npayPayment, ngenPaymentSettled));

        // Missing value detection across the three files
        if (!hasCeb) {
            if (!(hasNgen && hasNpay)) {
                errors.add("No CEB Assist data found for this account");
                missingFields.add("CEB Assist record");
            }
        } else {
            if (isBlank(prevReadingDate)) { missingFields.add("Previous Reading Date (CEB)"); errors.add("Missing value: Previous Reading Date (CEB)"); }
            if (isBlank(currReadingDate)) { missingFields.add("Current Reading Date (CEB)"); errors.add("Missing value: Current Reading Date (CEB)"); }
        }
        if (!hasNgen) { errors.add("No NGEN billing data found for this account"); missingFields.add("NGEN record"); }
        else {
            if (kwhImport == null) { missingFields.add("kWh Import (NGEN)"); errors.add("Missing value: kWh Import (NGEN)"); }
            if (kwhExport == null) { missingFields.add("kWh Export (NGEN)"); errors.add("Missing value: kWh Export (NGEN)"); }
            if (kwhSales == null) { missingFields.add("kWh Unit Sales (NGEN)"); errors.add("Missing value: kWh Unit Sales (NGEN)"); }
            if (ngenUnitRate == null) { missingFields.add("Unit Rate (NGEN)"); errors.add("Missing value: Unit Rate (NGEN)"); }
            if (ngenSalesAmount == null) { missingFields.add("kWh Sales Amount (NGEN)"); errors.add("Missing value: kWh Sales Amount (NGEN)"); }
            if (isBlank(ngenNetType)) { missingFields.add("Net Type (NGEN)"); errors.add("Missing value: Net Type (NGEN)"); }
        }
        if (!hasNpay) { errors.add("No NPAY billing data found for this account"); missingFields.add("NPAY record"); }
        else {
            if (isBlank(npayName)) { missingFields.add("Name (NPAY)"); errors.add("Missing value: Name (NPAY)"); }
            if (isBlank(npayNetType)) { missingFields.add("Net Type (NPAY)"); errors.add("Missing value: Net Type (NPAY)"); }
            if (npayEnergyPurchase == null) { missingFields.add("Energy Purchase (NPAY)"); errors.add("Missing value: Energy Purchase (NPAY)"); }
        }

        // Mismatch detection on merged fields
        if (Boolean.TRUE.equals(mergedNetType.get("mismatch"))) { mismatchFields.add("Net Type"); warnings.add(String.format("Net Type mismatch: NGEN='%s', NPAY='%s'", ngenNetType, npayNetType)); }
        if (Boolean.TRUE.equals(mergedEnergyPurchase.get("mismatch"))) { mismatchFields.add("Energy Purchase / kWh Sales Amount"); warnings.add(String.format("Energy Purchase / kWh Sales Amount mismatch: NGEN=%.2f, NPAY=%.2f", ngenSalesAmount, npayEnergyPurchase)); }
        if (Boolean.TRUE.equals(mergedBillSetOff.get("mismatch"))) { mismatchFields.add("Bill Set Off"); warnings.add(String.format("Bill Set Off mismatch: NGEN=%.2f, NPAY=%.2f", ngenBillSetOff, npayBillSetOff)); }
        if (Boolean.TRUE.equals(mergedRetentionMoney.get("mismatch"))) { mismatchFields.add("Retention Money"); warnings.add(String.format("Retention Money mismatch: NGEN=%.2f, NPAY=%.2f", ngenRetentionMoney, npayRetentionMoney)); }
        if (Boolean.TRUE.equals(mergedPayment.get("mismatch"))) { mismatchFields.add("Payment"); warnings.add(String.format("Payment mismatch: NGEN=%.2f, NPAY=%.2f", ngenPaymentSettled, npayPayment)); }

        boolean isMultiPayment = Boolean.TRUE.equals(row.get("isMultiplePayment"))
                || "MULTIPLE_PAYMENT".equalsIgnoreCase(strVal(row.get("status")));
        if (isMultiPayment) {
            row.put("isMultiplePayment", true);
            row.put("hasMultiplePayments", true);
            row.put("hasDuplicateSources", false);
        }

        if (accountNo == null || accountNo.trim().isEmpty()) errors.add("Account No is missing");

        // Incomplete merges / Zero payment: records missing billing data or with payment == 0 are auto-rejected
        Double paymentVal = parseDouble(row.get("payment"));
        boolean isZeroPayment = paymentVal != null && Math.abs(paymentVal) <= 1e-4;

        boolean incomplete = (!hasNgen && !hasNpay) || (hasCeb && (!hasNgen || !hasNpay)) || isZeroPayment;
        if (incomplete) {
            row.put("rejected", true);
            if (!hasNgen && !hasNpay) {
                row.put("rejectionReason", "Incomplete merge — missing both NGEN generation and NPAY payment records");
            } else if (hasCeb && !hasNgen) {
                row.put("rejectionReason", "Missing in NGEN");
            } else if (hasCeb && !hasNpay) {
                row.put("rejectionReason", "Missing in NPAY");
            } else if (isZeroPayment) {
                row.put("rejectionReason", "Payment amount is 0.00 — zero payment excluded from settlement");
            } else {
                row.put("rejectionReason", "Incomplete merge");
            }
        } else {
            row.remove("rejected");
            row.remove("rejectionReason");
            if (!hasCeb && !(hasNgen && hasNpay)) {
                warnings.add("Reading dates missing from CEB Assist");
            }
        }

        String status;
        if (incomplete) status = "REJECTED";
        else if (!errors.isEmpty()) status = "ERROR";
        else if (!warnings.isEmpty()) status = "WARNING";
        else if (isMultiPayment) status = "MULTIPLE_PAYMENT";
        else status = "VALID";

        row.put("errors", errors);
        row.put("warnings", warnings);
        row.put("missingFields", missingFields);
        row.put("mismatchFields", mismatchFields);
        row.put("status", status);
    }

    /**
     * Revalidates a SINGLE archived Monthly Customer Directory record in place, reusing the exact
     * same merged-row validation and Master-Data comparison rules used during import. This is an
     * additive helper for the post-Step-6 directory editing workflow — it introduces no new
     * validation logic and changes none of the existing import/comparison/approval behaviour.
     *
     * The Master-Data comparison flags (name / unit rate / net type) are recomputed from the
     * master* and main values already stored on the record, so no master-staging lookup is needed
     * after the import session has been finalized.
     */
    public void revalidateDirectoryRecord(Map<String, Object> row) {
        if (row == null) return;

        // 1) Re-run the standard merged-row validation (errors / warnings / status / mismatchFields).
        revalidateMergedRow(row);

        // 2) Recompute the Step 6 Master-Data comparison flags using the same comparison helpers.
        // ── Name ──
        String masterName = row.get("masterName") != null ? String.valueOf(row.get("masterName")) : null;
        String npayName = row.get("npayName") != null ? String.valueOf(row.get("npayName")) : null;
        if (Boolean.TRUE.equals(row.get("nameApproved"))) {
            row.put("nameMatch", "MATCH");
        } else if (masterName != null && !"—".equals(masterName) && npayName != null && !npayName.trim().isEmpty()) {
            row.put("nameMatch", namesMatch(masterName, npayName) ? "MATCH" : "MISMATCH");
        }

        // ── Unit Rate ──
        Double masterUnitRate = parseDouble(row.get("masterUnitRate"));
        Double mainUnitRate = parseDouble(row.get("ngenUnitRate"));
        row.put("mainUnitRate", mainUnitRate);
        if (masterUnitRate != null && mainUnitRate != null) {
            if (Math.abs(masterUnitRate - mainUnitRate) > 1e-6) {
                row.put("unitRateMatch", Boolean.TRUE.equals(row.get("unitRateApproved")) ? "MATCH" : "MISMATCH");
            } else {
                row.put("unitRateMatch", "MATCH");
            }
        }

        // ── Net Type ──
        String masterNetType = row.get("masterNetType") != null ? String.valueOf(row.get("masterNetType")) : null;
        String ngenNetType = row.get("ngenNetType") != null ? String.valueOf(row.get("ngenNetType")) : null;
        String npayNetType = row.get("npayNetType") != null ? String.valueOf(row.get("npayNetType")) : null;
        String mainNetType = (ngenNetType != null && !ngenNetType.trim().isEmpty())
                ? ngenNetType
                : (npayNetType != null && !npayNetType.trim().isEmpty() ? npayNetType : null);
        row.put("mainNetType", mainNetType);
        if (masterNetType != null && mainNetType != null) {
            String normMaster = ExcelValidationService.normalizeSolarType(masterNetType);
            String normMain = ExcelValidationService.normalizeSolarType(mainNetType);
            if (normMaster != null && normMain != null && !normMaster.equals(normMain)) {
                row.put("netTypeMatch", Boolean.TRUE.equals(row.get("netTypeApproved")) ? "MATCH" : "MISMATCH");
            } else {
                row.put("netTypeMatch", "MATCH");
            }
        }
    }

    // ── Step 5 merge helpers ─────────────────────────────────────────────
    private Double numOrNull(Map<String, Object> m, String key) {
        if (m == null) return null;
        Object v = m.get(key);
        if (v == null) return null;
        if (v instanceof Number) return ((Number) v).doubleValue();
        try { return Double.valueOf(Double.parseDouble(v.toString().trim())); } catch (Exception e) { return null; }
    }

    private Double effectiveNum(boolean npayPresent, Double npayVal, Double ngenVal) {
        if (npayPresent) return npayVal != null ? npayVal : 0.0;
        return ngenVal != null ? ngenVal : 0.0;
    }

    private Map<String, Object> buildMergedNum(Double ngenVal, Double npayVal, boolean ngenPresent, boolean npayPresent) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ngen", ngenVal);
        m.put("npay", npayVal);
        boolean mismatch = false;
        String source;
        Double display = null;
        if (ngenPresent && npayPresent) {
            source = "BOTH";
            boolean nn = ngenVal != null, pn = npayVal != null;
            if (nn && pn) {
                if (Math.abs(ngenVal - npayVal) > 0.05) mismatch = true;
                else display = ngenVal;
            } else if (nn) display = ngenVal;
            else if (pn) display = npayVal;
        } else if (ngenPresent) { source = "NGEN"; display = ngenVal; }
        else if (npayPresent) { source = "NPAY"; display = npayVal; }
        else { source = "NONE"; }
        m.put("mismatch", mismatch);
        m.put("source", source);
        m.put("display", display);
        return m;
    }

    private Map<String, Object> buildMergedType(String ngenType, String npayType) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ngen", ngenType);
        m.put("npay", npayType);
        boolean ngenPresent = ngenType != null && !ngenType.trim().isEmpty();
        boolean npayPresent = npayType != null && !npayType.trim().isEmpty();
        boolean mismatch = false;
        String source;
        String display = null;
        if (ngenPresent && npayPresent) {
            source = "BOTH";
            String a = ExcelValidationService.normalizeSolarType(ngenType);
            String b = ExcelValidationService.normalizeSolarType(npayType);
            if (a != null && b != null && !a.equalsIgnoreCase(b)) mismatch = true;
            else display = ngenType;
        } else if (ngenPresent) { source = "NGEN"; display = ngenType; }
        else if (npayPresent) { source = "NPAY"; display = npayType; }
        else { source = "NONE"; }
        m.put("mismatch", mismatch);
        m.put("source", source);
        m.put("display", display);
        return m;
    }

    /**
     * Builds a display/review-only row for a single duplicate source record (an extra NGEN or NPAY
     * occurrence beyond the merged primary). The row carries Account No, source file, source row
     * number, duplicate reason and status = DUPLICATE, and is fully editable/deletable in Step 5.
     */
    private Map<String, Object> buildDuplicateEntryRow(int rowNum, String acc, boolean isNgen,
                                                       Map<String, Object> src, String dupReason, String occLabel,
                                                       boolean isOriginal, Object originalRowNum) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("rowNum", rowNum);
        row.put("accountNo", acc);

        // Master placeholders (no Master Data lookup in Step 5)
        row.put("customerName", "—"); row.put("customerAddress", "—"); row.put("refNo", "—");
        row.put("costCode", "—"); row.put("mobileNo", "—"); row.put("panelCapacity", null);
        row.put("agreementDate", null); row.put("bankCode", "—"); row.put("branchCode", "—");
        row.put("bankAccountNo", "—"); row.put("solarType", null); row.put("tariffType", null);
        row.put("billingMode", null);

        row.put("isDuplicateEntry", true);
        row.put("isOriginalDuplicate", isOriginal);
        row.put("originalRowNum", originalRowNum);
        row.put("duplicateReason", dupReason);
        row.put("duplicateOccurrence", occLabel);
        row.put("hasCeb", false);
        row.put("cebName", "");
        row.put("prevReadingDate", null);
        row.put("currReadingDate", null);

        if (isNgen) {
            row.put("sourceFile", "NGEN");
            row.put("sourceRowNum", src.get("rowNum"));
            row.put("hasNgen", true);
            row.put("hasNpay", false);
            row.put("ngenSourceCount", 1);
            row.put("npaySourceCount", 0);
            Double kwhImport = numOrNull(src, "kwhImport");
            Double kwhExport = numOrNull(src, "kwhExport");
            Double kwhSales = numOrNull(src, "kwhSales");
            Double ngenUnitRate = numOrNull(src, "ngenUnitRate");
            Double ngenBillSetOff = numOrNull(src, "billSetOff");
            Double ngenRetentionMoney = numOrNull(src, "retentionMoney");
            Double ngenSalesAmount = numOrNull(src, "salesAmount");
            if ((ngenSalesAmount == null || ngenSalesAmount == 0.0) && kwhSales != null && kwhSales > 0) {
                if (kwhExport != null && kwhSales > kwhExport) {
                    ngenSalesAmount = kwhSales;
                }
            }
            Double ngenPaymentSettled = numOrNull(src, "paymentSettled");
            Double ngenOutstandingBalance = numOrNull(src, "outstandingBalance");
            String ngenNetType = (String) src.get("ngenNetType");
            row.put("kwhImport", kwhImport);
            row.put("kwhExport", kwhExport);
            row.put("kwhSales", kwhSales);
            row.put("ngenUnitRate", ngenUnitRate);
            row.put("unitRate", ngenUnitRate);
            row.put("ngenBillSetOff", ngenBillSetOff);
            row.put("ngenRetentionMoney", ngenRetentionMoney);
            row.put("ngenNetType", ngenNetType);
            row.put("salesAmount", ngenSalesAmount);
            row.put("paymentSettled", ngenPaymentSettled);
            row.put("outstandingBalance", ngenOutstandingBalance);
            row.put("npayNetType", null); row.put("npayName", null);
            row.put("npayEnergyPurchase", null); row.put("npayBillSetOff", null);
            row.put("npayRetentionMoney", null); row.put("npayPayment", null);
            row.put("mergedNetType", buildMergedType(ngenNetType, null));
            row.put("mergedEnergyPurchase", buildMergedNum(ngenSalesAmount, null, true, false));
            row.put("mergedBillSetOff", buildMergedNum(ngenBillSetOff, null, true, false));
            row.put("mergedRetentionMoney", buildMergedNum(ngenRetentionMoney, null, true, false));
            row.put("mergedPayment", buildMergedNum(ngenPaymentSettled, null, true, false));
            row.put("energyPurchase", ngenSalesAmount != null ? ngenSalesAmount : 0.0);
            row.put("billSetOff", ngenBillSetOff != null ? ngenBillSetOff : 0.0);
            row.put("retentionMoney", ngenRetentionMoney != null ? ngenRetentionMoney : 0.0);
            row.put("payment", ngenPaymentSettled != null ? ngenPaymentSettled : 0.0);
        } else {
            row.put("sourceFile", "NPAY");
            row.put("sourceRowNum", src.get("rowNum"));
            row.put("hasNgen", false);
            row.put("hasNpay", true);
            row.put("ngenSourceCount", 0);
            row.put("npaySourceCount", 1);
            String npayNetType = (String) src.get("npayNetType");
            String npayName = (String) src.get("npayName");
            Double npayEnergyPurchase = numOrNull(src, "energyPurchase");
            Double npayBillSetOff = numOrNull(src, "billSetOff");
            Double npayRetentionMoney = numOrNull(src, "retentionMoney");
            Double npayPayment = numOrNull(src, "payment");
            row.put("kwhImport", null); row.put("kwhExport", null); row.put("kwhSales", null);
            row.put("ngenUnitRate", null); row.put("unitRate", null);
            row.put("ngenBillSetOff", null); row.put("ngenRetentionMoney", null);
            row.put("ngenNetType", null); row.put("salesAmount", null); row.put("paymentSettled", null);
            row.put("outstandingBalance", null);
            row.put("npayNetType", npayNetType);
            row.put("npayName", npayName);
            row.put("npayEnergyPurchase", npayEnergyPurchase);
            row.put("npayBillSetOff", npayBillSetOff);
            row.put("npayRetentionMoney", npayRetentionMoney);
            row.put("npayPayment", npayPayment);
            row.put("mergedNetType", buildMergedType(null, npayNetType));
            row.put("mergedEnergyPurchase", buildMergedNum(null, npayEnergyPurchase, false, true));
            row.put("mergedBillSetOff", buildMergedNum(null, npayBillSetOff, false, true));
            row.put("mergedRetentionMoney", buildMergedNum(null, npayRetentionMoney, false, true));
            row.put("mergedPayment", buildMergedNum(null, npayPayment, false, true));
            row.put("energyPurchase", npayEnergyPurchase != null ? npayEnergyPurchase : 0.0);
            row.put("billSetOff", npayBillSetOff != null ? npayBillSetOff : 0.0);
            row.put("retentionMoney", npayRetentionMoney != null ? npayRetentionMoney : 0.0);
            row.put("payment", npayPayment != null ? npayPayment : 0.0);
        }

        List<String> warnings = new ArrayList<>();
        warnings.add(dupReason);
        row.put("errors", new ArrayList<String>());
        row.put("warnings", warnings);
        row.put("missingFields", new ArrayList<String>());
        row.put("mismatchFields", new ArrayList<String>());
        row.put("status", "DUPLICATE");
        return row;
    }

    /**
     * Lightweight revalidation for a duplicate-entry row: rebuilds the merged display objects from
     * its single-source values (in case the user edited them) but always keeps status = DUPLICATE
     * and does not apply cross-file missing-value errors.
     */
    private void revalidateDuplicateEntryRow(Map<String, Object> row) {
        boolean hasNgen = Boolean.TRUE.equals(row.get("hasNgen"));
        boolean hasNpay = Boolean.TRUE.equals(row.get("hasNpay"));
        Double ngenBillSetOff = parseDouble(row.get("ngenBillSetOff"));
        Double ngenRetentionMoney = parseDouble(row.get("ngenRetentionMoney"));
        Double ngenSalesAmount = parseDouble(row.get("salesAmount"));
        Double kwhSales = parseDouble(row.get("kwhSales"));
        Double kwhExport = parseDouble(row.get("kwhExport"));
        if ((ngenSalesAmount == null || ngenSalesAmount == 0.0) && kwhSales != null && kwhSales > 0) {
            if (kwhExport != null && kwhSales > kwhExport) {
                ngenSalesAmount = kwhSales;
                row.put("salesAmount", ngenSalesAmount);
            }
        }
        Double ngenPaymentSettled = parseDouble(row.get("paymentSettled"));
        Double ngenUnitRate = parseDouble(row.get("ngenUnitRate"));
        String ngenNetType = (String) row.get("ngenNetType");
        Double npayEnergyPurchase = parseDouble(row.get("npayEnergyPurchase"));
        Double npayBillSetOff = parseDouble(row.get("npayBillSetOff"));
        Double npayRetentionMoney = parseDouble(row.get("npayRetentionMoney"));
        Double npayPayment = parseDouble(row.get("npayPayment"));
        String npayNetType = (String) row.get("npayNetType");

        row.put("mergedNetType", buildMergedType(ngenNetType, npayNetType));
        row.put("mergedEnergyPurchase", buildMergedNum(ngenSalesAmount, npayEnergyPurchase, hasNgen, hasNpay));
        row.put("mergedBillSetOff", buildMergedNum(ngenBillSetOff, npayBillSetOff, hasNgen, hasNpay));
        row.put("mergedRetentionMoney", buildMergedNum(ngenRetentionMoney, npayRetentionMoney, hasNgen, hasNpay));
        row.put("mergedPayment", buildMergedNum(ngenPaymentSettled, npayPayment, hasNgen, hasNpay));
        row.put("unitRate", ngenUnitRate);
        row.put("energyPurchase", effectiveNum(hasNpay, npayEnergyPurchase, ngenSalesAmount));
        row.put("billSetOff", effectiveNum(hasNpay, npayBillSetOff, ngenBillSetOff));
        row.put("retentionMoney", effectiveNum(hasNpay, npayRetentionMoney, ngenRetentionMoney));
        row.put("payment", effectiveNum(hasNpay, npayPayment, ngenPaymentSettled));

        List<String> warnings = new ArrayList<>();
        Object dr = row.get("duplicateReason");
        if (dr != null) warnings.add(dr.toString());
        row.put("errors", new ArrayList<String>());
        row.put("warnings", warnings);
        row.put("missingFields", new ArrayList<String>());
        row.put("mismatchFields", new ArrayList<String>());
        row.put("status", "DUPLICATE");
    }

    /**
     * Returns the Step 5 display dataset: each merged primary row followed by any of its duplicate
     * source records, so all duplicate occurrences are visible and grouped together. Internal
     * callers (Step 6, finalize) keep using {@link #getMainDataset} which is primary-only.
     */
    public List<Map<String, Object>> getMainDatasetWithDuplicates(Long sessionId) {
        if (!MAIN_DATA_CACHE.containsKey(sessionId)) {
            try {
                generateMainDataset(sessionId);
            } catch (Exception ignored) {}
        }
        List<Map<String, Object>> primary = MAIN_DATA_CACHE.getOrDefault(sessionId, new ArrayList<>());
        for (Map<String, Object> p : primary) {
            Double sa = parseDouble(p.get("salesAmount"));
            Double ks = parseDouble(p.get("kwhSales"));
            Double ep = parseDouble(p.get("npayEnergyPurchase"));
            Double ex = parseDouble(p.get("kwhExport"));
            if ((sa == null || sa == 0.0) && ks != null && ks > 0
                    && ((ep != null && Math.abs(ks - ep) <= 0.05) || (ex != null && ks > ex))) {
                revalidateMergedRow(p);
            }
        }
        List<Map<String, Object>> dups = MAIN_DUP_CACHE.getOrDefault(sessionId, new ArrayList<>());
        List<Map<String, Object>> rejected = MAIN_REJECTED_CACHE.getOrDefault(sessionId, new ArrayList<>());
        if (dups.isEmpty() && rejected.isEmpty()) return new ArrayList<>(primary);

        Map<String, List<Map<String, Object>>> dupByAcc = new LinkedHashMap<>();
        for (Map<String, Object> d : dups) {
            String acc = (String) d.get("accountNo");
            dupByAcc.computeIfAbsent(acc, k -> new ArrayList<>()).add(d);
        }
        List<Map<String, Object>> combined = new ArrayList<>();
        for (Map<String, Object> p : primary) {
            combined.add(p);
            List<Map<String, Object>> group = dupByAcc.remove((String) p.get("accountNo"));
            if (group != null) combined.addAll(group);
        }
        // Rejected (incomplete merge) rows are appended for review only. They are never returned by
        // getMainDataset (used by Step 6 / finalize), so they are excluded from the final import.
        // Attach any duplicate source records for those accounts too, so an incomplete account's
        // duplicates remain visible in the Duplicates section.
        for (Map<String, Object> r : rejected) {
            combined.add(r);
            List<Map<String, Object>> group = dupByAcc.remove((String) r.get("accountNo"));
            if (group != null) combined.addAll(group);
        }
        // Any remaining duplicate source records belong to accounts that were neither a merged
        // primary nor a rejected row — append them so no duplicate is ever dropped from the view.
        for (List<Map<String, Object>> group : dupByAcc.values()) {
            combined.addAll(group);
        }
        return combined;
    }

    /**
     * Converts a reviewed row's Officer-side validation state (status, errors, warnings and
     * unresolved name/unit-rate/net-type mismatches) into the staging format the Admin review
     * reads: [0] = validationStatus (VALID / INVALID / DUPLICATE / WARNING) and [1] = a JSON
     * array of structured {field, errorMessage, warning} messages. Pure carry-over — it never
     * re-validates or alters the row.
     */
    private List<BillingUploadStaging> batchSaveStaging(List<BillingUploadStaging> items) {
        if (items == null || items.isEmpty()) return Collections.emptyList();
        String sql = "INSERT INTO billing_upload_staging (upload_batch_id, raw_json, validation_status, validation_errors, row_type, created_at) "
                   + "VALUES (?, ?, ?, ?, ?, ?)";
        int batchSize = 1000;
        java.sql.Timestamp now = java.sql.Timestamp.valueOf(java.time.LocalDateTime.now());
        jdbcTemplate.batchUpdate(sql, items, batchSize, (ps, item) -> {
            ps.setLong(1, item.getUploadBatchId());
            ps.setString(2, item.getRawJson());
            ps.setString(3, item.getValidationStatus() != null ? item.getValidationStatus() : "VALID");
            ps.setString(4, item.getValidationErrors());
            ps.setString(5, item.getRowType() != null ? item.getRowType() : "BILLING");
            ps.setTimestamp(6, item.getCreatedAt() != null ? java.sql.Timestamp.valueOf(item.getCreatedAt()) : now);
        });
        return items;
    }

    private String[] stagedValidation(Map<String, Object> row, ObjectMapper mapper) {
        List<Map<String, Object>> messages = new ArrayList<>();
        boolean hasError = false, hasWarning = false;

        if (row.get("errors") instanceof List) {
            for (Object e : (List<?>) row.get("errors")) {
                Map<String, Object> m = new LinkedHashMap<>();
                if (e instanceof Map) {
                    Map<?, ?> em = (Map<?, ?>) e;
                    m.put("field", em.get("field") != null ? em.get("field") : "general");
                    m.put("errorMessage", em.get("errorMessage") != null ? em.get("errorMessage") : String.valueOf(e));
                    m.put("warning", Boolean.TRUE.equals(em.get("warning")));
                    if (!Boolean.TRUE.equals(em.get("warning"))) hasError = true; else hasWarning = true;
                } else {
                    m.put("field", "general");
                    m.put("errorMessage", String.valueOf(e));
                    m.put("warning", false);
                    hasError = true;
                }
                messages.add(m);
            }
        }
        if (row.get("warnings") instanceof List) {
            for (Object w : (List<?>) row.get("warnings")) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("field", "general");
                m.put("errorMessage", String.valueOf(w));
                m.put("warning", true);
                messages.add(m);
                hasWarning = true;
            }
        }
        // Unresolved Step 6 mismatches are preserved as warning messages (approved mismatches no
        // longer carry the MISMATCH flag, so they are not re-reported).
        if ("MISMATCH".equals(row.get("nameMatch"))) {
            messages.add(mismatchMessage("customerName", "Name mismatch between Master Data and NPAY."));
            hasWarning = true;
        }
        if ("MISMATCH".equals(row.get("unitRateMatch"))) {
            messages.add(mismatchMessage("unitRate", "Unit Rate mismatch between Master Data and NGEN."));
            hasWarning = true;
        }
        if ("MISMATCH".equals(row.get("netTypeMatch"))) {
            messages.add(mismatchMessage("netType", "Net Type mismatch between Master Data and NGEN."));
            hasWarning = true;
        }

        String rowStatus = row.get("status") != null ? String.valueOf(row.get("status")).trim().toUpperCase() : "";
        String validationStatus;
        if ("DUPLICATE".equals(rowStatus)) {
            validationStatus = "DUPLICATE";
        } else if (hasError || "ERROR".equals(rowStatus) || "INVALID".equals(rowStatus)) {
            validationStatus = "INVALID";
        } else if (hasWarning || "WARNING".equals(rowStatus)) {
            validationStatus = "WARNING";
        } else {
            validationStatus = "VALID";
        }

        String errorsJson;
        try {
            errorsJson = mapper.writeValueAsString(messages);
        } catch (Exception e) {
            errorsJson = "[]";
        }
        return new String[]{validationStatus, errorsJson};
    }

    private Map<String, Object> mismatchMessage(String field, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("field", field);
        m.put("errorMessage", message);
        m.put("warning", true);
        return m;
    }

    @Transactional
    public Map<String, Object> finalizeImport(Long sessionId, String username,
                                              Map<String, Map<String, Object>> corrections, boolean isAdmin) throws Exception {
        ImportSession session = sessionRepository.findById(sessionId.longValue())
                .orElseThrow(() -> new IllegalArgumentException("Import session not found: " + sessionId));

        // Require Step 6 (Master Data Comparison) to be approved before finalization
        if (!"MASTER_COMPARISON_APPROVED".equals(session.getStage())) {
            throw new IllegalStateException("Master Data comparison must be approved before finalizing. Current stage: " + session.getStage());
        }

        List<Map<String, Object>> mainDataset = getMainDataset(sessionId);
        if (mainDataset.isEmpty()) {
            throw new IllegalStateException("No Main Dataset found. Please approve files first.");
        }

        List<Map<String, Object>> masterStaged = loadMasterDataFromStaging(sessionId);

        Set<String> validMasterAccounts = new HashSet<>();
        for (Map<String, Object> row : mainDataset) {
            if (!Boolean.TRUE.equals(row.get("masterOnly")) && row.get("accountNo") != null) {
                validMasterAccounts.add(row.get("accountNo").toString().trim());
            }
        }

        // Apply corrections overlay to main dataset rows
        List<Map<String, Object>> correctedDataset = new ArrayList<>();
        // Original (pre-correction) row for every corrected row, so Officer corrections can be
        // logged into the Admin Correction History when staging.
        Map<Map<String, Object>, Map<String, Object>> correctionOriginals = new IdentityHashMap<>();
        int skippedCount = 0;

        for (Map<String, Object> row : mainDataset) {
            // Master-only rows (Master Data records with no matching Main Data Set billing) are
            // shown in Step 6 for completeness but carry no importable billing — exclude them from
            // the final import. Their customer profiles are still persisted from masterStaged below.
            if (Boolean.TRUE.equals(row.get("masterOnly"))) continue;
            String accountNo = (String) row.get("accountNo");
            String rowNumStr = String.valueOf(row.get("rowNum"));

            Map<String, Object> corr = null;
            if (corrections != null) {
                if (corrections.containsKey(rowNumStr)) {
                    corr = corrections.get(rowNumStr);
                } else if (accountNo != null && corrections.containsKey(accountNo)) {
                    corr = corrections.get(accountNo);
                }
            }

            if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                skippedCount++;
                Map<String, Object> finalRow = new LinkedHashMap<>(row);
                finalRow.put("status", "REJECTED");
                finalRow.put("rejected", true);
                if (corr.containsKey("rejectionReason")) {
                    finalRow.put("rejectionReason", corr.get("rejectionReason"));
                } else if (corr.containsKey("deleteReason")) {
                    finalRow.put("rejectionReason", corr.get("deleteReason"));
                } else {
                    finalRow.put("rejectionReason", "Rejected during Step 6 review");
                }
                correctedDataset.add(finalRow);
                continue;
            }

            Map<String, Object> finalRow = new LinkedHashMap<>(row);
            if (corr != null) {
                finalRow.putAll(corr);
                correctionOriginals.put(finalRow, row);
            }
            correctedDataset.add(finalRow);
        }

        if (!isAdmin) {
            // --- OFFICER STAGING FLOW ---
            UploadHistory uploadHistory = new UploadHistory(
                    "Multi-File Import (Session " + sessionId + ")",
                    username,
                    "PENDING_APPROVAL",
                    correctedDataset.size(),
                    0, 0, 0
            );
            uploadHistory = uploadHistoryRepository.save(uploadHistory);
            final Long uploadId = uploadHistory.getId();

            ObjectMapper mapper = OBJECT_MAPPER;
            int stagedErrorRows = 0;

            // Stage customer profiles — carrying over each row's Officer-review validation result
            // (status + structured messages) instead of hardcoding VALID, so the Admin review shows
            // exactly what the Officer saw.
            List<BillingUploadStaging> customerProfileStagings = new ArrayList<>();
            for (Map<String, Object> mc : masterStaged) {
                String acc = (String) mc.get("accountNo");
                boolean isDeleted = false;
                if (corrections != null) {
                    if (corrections.containsKey(acc) && Boolean.TRUE.equals(corrections.get(acc).get("deleted"))) isDeleted = true;
                    String rNum = String.valueOf(mc.get("rowNum"));
                    if (corrections.containsKey(rNum) && Boolean.TRUE.equals(corrections.get(rNum).get("deleted"))) isDeleted = true;
                }
                if (isDeleted) continue;

                boolean isMasterOnlyRejected = acc != null && !validMasterAccounts.contains(acc.trim());
                if (isMasterOnlyRejected) continue;

                String[] validation = stagedValidation(mc, mapper);
                String valStatus = validation[0];
                String valReason = validation[1];
                if ("INVALID".equals(valStatus)) {
                    stagedErrorRows++;
                }

                customerProfileStagings.add(new BillingUploadStaging(
                        uploadId,
                        mapper.writeValueAsString(mc),
                        valStatus,
                        valReason,
                        "CUSTOMER_PROFILE"
                ));
            }
            if (!customerProfileStagings.isEmpty()) {
                batchSaveStaging(customerProfileStagings);
            }

            // Stage billing records with their Officer-review validation preserved; Step 6
            // corrections are logged as APPROVED change entries so the Admin Correction History
            // shows what the Officer changed. Build primaryRowByAccount hash map for O(1) duplicate lookup.
            Map<String, Map<String, Object>> primaryRowByAccount = new HashMap<>();
            List<BillingUploadStaging> billingStagings = new ArrayList<>();
            List<Map<String, Object>> billingRowsWithStaging = new ArrayList<>();

            for (Map<String, Object> row : correctedDataset) {
                String acc = (String) row.get("accountNo");
                if (acc != null && !acc.trim().isEmpty() && !primaryRowByAccount.containsKey(acc.trim())) {
                    primaryRowByAccount.put(acc.trim(), row);
                }
                if (safeParseDate(strVal(row.get("prevReadingDate"))) == null && safeParseDate(strVal(row.get("fromDate"))) == null) {
                    row.put("fromDate", LocalDate.now().withDayOfMonth(1).toString());
                }
                if (safeParseDate(strVal(row.get("currReadingDate"))) == null && safeParseDate(strVal(row.get("toDate"))) == null) {
                    row.put("toDate", LocalDate.now().toString());
                }
                String[] validation = stagedValidation(row, mapper);
                if ("INVALID".equals(validation[0])) stagedErrorRows++;

                BillingUploadStaging staging = new BillingUploadStaging(
                        uploadId,
                        mapper.writeValueAsString(row),
                        validation[0],
                        validation[1],
                        "BILLING"
                );
                billingStagings.add(staging);
                billingRowsWithStaging.add(row);
            }

            batchSaveStaging(billingStagings);
            List<StagingChangeLog> changeLogsToSave = new ArrayList<>();
            if (!correctionOriginals.isEmpty()) {
                List<Long> savedIds = jdbcTemplate.queryForList(
                        "SELECT staging_id FROM billing_upload_staging WHERE upload_batch_id = ? AND row_type = 'BILLING' ORDER BY staging_id ASC",
                        Long.class, uploadId
                );
                for (int i = 0; i < billingRowsWithStaging.size(); i++) {
                    Map<String, Object> row = billingRowsWithStaging.get(i);
                    Map<String, Object> original = correctionOriginals.get(row);
                    if (original != null && i < savedIds.size()) {
                        try {
                            Long stagingId = savedIds.get(i);
                            StagingChangeLog changeLog = new StagingChangeLog(
                                    uploadId,
                                    stagingId,
                                    "BILLING",
                                    "EDIT",
                                    mapper.writeValueAsString(original),
                                    mapper.writeValueAsString(row),
                                    username
                            );
                            changeLog.setStatus("APPROVED");
                            changeLogsToSave.add(changeLog);
                        } catch (Exception e) {
                            e.printStackTrace();
                        }
                    }
                }
            }
            if (!changeLogsToSave.isEmpty()) {
                stagingChangeLogRepository.saveAll(changeLogsToSave);
            }

            List<Map<String, Object>> duplicateDataset = MAIN_DUP_CACHE.getOrDefault(sessionId, new ArrayList<>());
            List<BillingUploadStaging> dupStagings = new ArrayList<>();
            for (Map<String, Object> row : duplicateDataset) {
                String acc = (String) row.get("accountNo");
                String prevReadingDateStr = (String) row.get("prevReadingDate");
                String currReadingDateStr = (String) row.get("currReadingDate");
                if (prevReadingDateStr == null || prevReadingDateStr.isEmpty() || "—".equals(prevReadingDateStr)) {
                    Map<String, Object> primaryRow = acc != null ? primaryRowByAccount.get(acc.trim()) : null;
                    if (primaryRow != null) {
                        row.put("prevReadingDate", primaryRow.get("prevReadingDate"));
                        row.put("currReadingDate", primaryRow.get("currReadingDate"));
                    }
                }
                if (safeParseDate(strVal(row.get("prevReadingDate"))) == null && safeParseDate(strVal(row.get("fromDate"))) == null) {
                    row.put("fromDate", LocalDate.now().withDayOfMonth(1).toString());
                }
                if (safeParseDate(strVal(row.get("currReadingDate"))) == null && safeParseDate(strVal(row.get("toDate"))) == null) {
                    row.put("toDate", LocalDate.now().toString());
                }

                String[] validation = stagedValidation(row, mapper);
                if ("INVALID".equals(validation[0])) stagedErrorRows++;

                dupStagings.add(new BillingUploadStaging(
                        uploadId,
                        mapper.writeValueAsString(row),
                        "DUPLICATE",
                        validation[1],
                        "BILLING"
                ));
            }
            if (!dupStagings.isEmpty()) {
                batchSaveStaging(dupStagings);
            }

            uploadHistory.setErrorsCount(stagedErrorRows);
            uploadHistoryRepository.save(uploadHistory);

            session.setStage("COMPLETED");
            sessionRepository.save(session);

            cleanupCebStaging(sessionId);
            cleanupMasterStaging(sessionId);
            cleanupNgenStaging(sessionId);
            cleanupNpayStaging(sessionId);
            MAIN_DATA_CACHE.remove(sessionId);
            MAIN_DUP_CACHE.remove(sessionId);

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("sessionId", sessionId);
            result.put("stage", "PENDING_APPROVAL");
            result.put("message", "Import batch successfully submitted for Admin approval.");
            return result;
        }

        // --- ADMIN IMMEDIATE LIVE WRITE FLOW ---
        UploadHistory uploadHistory = new UploadHistory(
                "Multi-File Import (Session " + sessionId + ")",
                username,
                "SUCCESS",
                correctedDataset.size(),
                0, 0, 0
        );
        uploadHistory = uploadHistoryRepository.save(uploadHistory);
        final Long uploadId = uploadHistory.getId();

        int newCustCount = 0;
        Map<String, Customer> processedCustomers = new HashMap<>();

        // Optimization with Hashing:
        // Pre-load reference tables into in-memory HashMaps for O(1) resolution
        Map<String, CostCode> costCodeHash = new HashMap<>();
        costCodeRepository.findAll().forEach(cc -> {
            if (cc.getCostCode() != null) costCodeHash.put(cc.getCostCode().trim(), cc);
        });

        Map<String, NetType> netTypeHash = new HashMap<>();
        Set<String> validNetTypeNames = new HashSet<>();
        netTypeRepository.findAll().forEach(nt -> {
            if (nt.getName() != null) {
                String rawName = nt.getName().trim();
                netTypeHash.put(rawName.toUpperCase(), nt);
                validNetTypeNames.add(rawName);
                String norm = ExcelValidationService.normalizeSolarType(rawName);
                if (norm != null) validNetTypeNames.add(norm);
                validNetTypeNames.add(rawName.toUpperCase());
            }
        });

        Map<String, ExpenseCode> expenseCodeHash = new HashMap<>();
        expenseCodeRepository.findAll().forEach(ec -> {
            if (ec.getExpCode() != null) expenseCodeHash.put(ec.getExpCode().trim().toUpperCase(), ec);
        });

        // Pre-load all candidate customers in one batch query into a HashMap
        Set<String> allAccountNos = new HashSet<>();
        for (Map<String, Object> stagedCust : masterStaged) {
            String acc = (String) stagedCust.get("accountNo");
            if (acc != null && !acc.trim().isEmpty()) {
                allAccountNos.add(acc.trim());
            }
        }
        for (Map<String, Object> row : correctedDataset) {
            String acc = (String) row.get("accountNo");
            if (acc != null && !acc.trim().isEmpty()) {
                allAccountNos.add(acc.trim());
            }
        }
        List<Map<String, Object>> duplicateDataset = MAIN_DUP_CACHE.getOrDefault(sessionId, new ArrayList<>());
        for (Map<String, Object> row : duplicateDataset) {
            String acc = (String) row.get("accountNo");
            if (acc != null && !acc.trim().isEmpty()) {
                allAccountNos.add(acc.trim());
            }
        }

        Map<String, Customer> existingCustomerHash = new HashMap<>();
        if (!allAccountNos.isEmpty()) {
            customerRepository.findAllById(allAccountNos).forEach(c -> existingCustomerHash.put(c.getAccountNo(), c));
        }

        List<Customer> customersToSave = new ArrayList<>();

        // 1. Save / Update Customers
        for (Map<String, Object> stagedCust : masterStaged) {
            String accountNo = (String) stagedCust.get("accountNo");
            if (accountNo == null || accountNo.trim().isEmpty())
                continue;
            accountNo = accountNo.trim();

            boolean isDeleted = false;
            if (corrections != null) {
                if (corrections.containsKey(accountNo) && Boolean.TRUE.equals(corrections.get(accountNo).get("deleted"))) isDeleted = true;
                String rNum = String.valueOf(stagedCust.get("rowNum"));
                if (corrections.containsKey(rNum) && Boolean.TRUE.equals(corrections.get(rNum).get("deleted"))) isDeleted = true;
            }
            if (isDeleted) continue;
            boolean isMasterOnlyRejected = !validMasterAccounts.contains(accountNo);
            if (isMasterOnlyRejected) continue;

            String customerName = (String) stagedCust.get("customerName");
            String customerAddress = (String) stagedCust.get("customerAddress");
            String refNo = (String) stagedCust.get("refNo");
            String costCode = (String) stagedCust.get("costCode");
            String mobileNo = (String) stagedCust.get("mobileNo");
            Double panelCapacity = stagedCust.get("panelCapacity") != null
                    ? ((Number) stagedCust.get("panelCapacity")).doubleValue()
                    : null;
            String agreementDate = (String) stagedCust.get("agreementDate");
            String bankCode = (String) stagedCust.get("bankCode");
            String branchCode = (String) stagedCust.get("branchCode");
            String bankAccountNo = (String) stagedCust.get("bankAccountNo");
            String solarType = ExcelValidationService.normalizeSolarType((String) stagedCust.get("solarType"));
            Double unitRate = stagedCust.get("unitRate") != null ? ((Number) stagedCust.get("unitRate")).doubleValue()
                    : null;
            String tariffType = (String) stagedCust.get("tariffType");
            String billingMode = (String) stagedCust.get("billingMode");

            LocalDate agrDate = agreementDate != null && !agreementDate.isEmpty() ? safeParseDate(agreementDate) : null;
            String targetDiv = "";
            if (session.getDivision() != null && !session.getDivision().trim().isEmpty()) {
                targetDiv = com.ceb.billing.utils.BranchDetector.canonicalDivision(session.getDivision().trim());
            }
            if (targetDiv.isEmpty() && isNotBlank(costCode)) {
                targetDiv = com.ceb.billing.utils.BranchDetector.divisionFromCostCode(costCode);
            }
            if (targetDiv.isEmpty()) {
                targetDiv = com.ceb.billing.utils.BranchDetector.canonicalDivision(branchCode);
            }
            if (targetDiv.isEmpty()) {
                String detBranch = com.ceb.billing.utils.BranchDetector.detectBranch(accountNo);
                if (detBranch != null && !detBranch.isEmpty()) targetDiv = detBranch;
            }
            String finalBranch = !targetDiv.isEmpty() ? targetDiv : (branchCode != null ? branchCode : "");

            Customer existing = existingCustomerHash.get(accountNo);
            Customer c;
            if (existing == null) {
                c = new Customer(accountNo, customerName, customerAddress, mobileNo,
                        agrDate, panelCapacity, bankCode, finalBranch, bankAccountNo, solarType);
                c.setRefNo(refNo);
                c.setUnitRate(unitRate);
                c.setTariffType(tariffType);
                c.setCreatedByUploadId(uploadId);
                if (finalBranch != null && !finalBranch.isEmpty()) {
                    c.setDivision(finalBranch);
                }
                newCustCount++;
                if (isNotBlank(costCode))
                    c.setCostCode(costCodeHash.get(costCode.trim()));
                if (isNotBlank(solarType))
                    c.setNetType(netTypeHash.get(solarType.trim().toUpperCase()));
                if (isNotBlank(billingMode))
                    c.setExpenseCode(expenseCodeHash.get(billingMode.trim().toUpperCase()));
            } else {
                c = existing;
                if (!targetDiv.isEmpty()) {
                    c.setDivision(targetDiv);
                } else if (finalBranch != null && !finalBranch.isEmpty() && (c.getDivision() == null || c.getDivision().isEmpty())) {
                    c.setDivision(finalBranch);
                }
                if (isNotBlank(customerName))
                    c.setCustomerName(customerName);
                if (isNotBlank(customerAddress))
                    c.setCustomerAddress(customerAddress);
                if (isNotBlank(mobileNo))
                    c.setMobileNo(mobileNo);
                if (isNotBlank(bankCode))
                    c.setBankCode(bankCode);
                if (isNotBlank(finalBranch))
                    c.setBranchCode(finalBranch);
                if (isNotBlank(bankAccountNo))
                    c.setBankAccountNo(bankAccountNo);
                if (agrDate != null)
                    c.setAgreementDate(agrDate);
                if (panelCapacity != null)
                    c.setPanelCapacity(panelCapacity);
                if (isNotBlank(solarType))
                    c.setSolarType(solarType);
                if (isNotBlank(refNo))
                    c.setRefNo(refNo);
                if (unitRate != null)
                    c.setUnitRate(unitRate);
                if (isNotBlank(tariffType))
                    c.setTariffType(tariffType);
                if (isNotBlank(costCode))
                    c.setCostCode(costCodeHash.get(costCode.trim()));
                if (isNotBlank(solarType))
                    c.setNetType(netTypeHash.get(solarType.trim().toUpperCase()));
                if (isNotBlank(billingMode))
                    c.setExpenseCode(expenseCodeHash.get(billingMode.trim().toUpperCase()));
            }
            excelValidationService.revalidateCustomer(c, validNetTypeNames);
            customersToSave.add(c);
            processedCustomers.put(accountNo, c);
            existingCustomerHash.put(accountNo, c);
        }

        if (!customersToSave.isEmpty()) {
            customerRepository.saveAll(customersToSave);
            if (customerHashIndexService != null) {
                customersToSave.forEach(customerHashIndexService::putOrUpdate);
            }
        }

        // Build primaryRowByAccount hash map for O(1) duplicate reading date resolution
        Map<String, Map<String, Object>> primaryRowByAccount = new HashMap<>();
        for (Map<String, Object> primaryRow : correctedDataset) {
            String acc = (String) primaryRow.get("accountNo");
            if (acc != null && !acc.trim().isEmpty() && !primaryRowByAccount.containsKey(acc.trim())) {
                primaryRowByAccount.put(acc.trim(), primaryRow);
            }
        }

        List<BillingRecord> billingToSave = new ArrayList<>();

        // 2. Save Billing Records
        for (Map<String, Object> row : correctedDataset) {
            String accountNo = (String) row.get("accountNo");
            Double energyPurchase = row.get("energyPurchase") != null ? ((Number) row.get("energyPurchase")).doubleValue() : 0.0;
            Double billSetOff = row.get("billSetOff") != null ? ((Number) row.get("billSetOff")).doubleValue() : 0.0;
            Double retentionMoney = row.get("retentionMoney") != null ? ((Number) row.get("retentionMoney")).doubleValue() : 0.0;
            Double payment = row.get("payment") != null ? ((Number) row.get("payment")).doubleValue() : 0.0;

            Customer cust = accountNo != null ? processedCustomers.get(accountNo) : null;
            if (cust == null && accountNo != null) {
                cust = existingCustomerHash.get(accountNo.trim());
            }
            if (cust == null) {
                continue;
            }

            String prevReadingDateStr = (String) row.get("prevReadingDate");
            String currReadingDateStr = (String) row.get("currReadingDate");
            LocalDate prevDate = safeParseDate(prevReadingDateStr);
            LocalDate currDate = safeParseDate(currReadingDateStr);

            LocalDate fromDate = prevDate != null ? prevDate : LocalDate.now().withDayOfMonth(1);
            LocalDate toDate = currDate != null ? currDate : LocalDate.now();

            Double kwhImport = row.get("kwhImport") != null ? ((Number) row.get("kwhImport")).doubleValue() : null;
            Double kwhExport = row.get("kwhExport") != null ? ((Number) row.get("kwhExport")).doubleValue() : null;
            Double kwhSales = row.get("kwhSales") != null ? ((Number) row.get("kwhSales")).doubleValue() : null;

            String refNoStr = isNotBlank(cust.getRefNo()) ? cust.getRefNo()
                    : "REF-" + accountNo + "-" + toDate.toString().replace("-", "");

            BillingRecord br = new BillingRecord();
            br.setCustomer(cust);
            br.setRefNo(refNoStr);
            br.setFromDate(fromDate);
            br.setToDate(toDate);
            br.setPrevReadingDate(prevDate);
            br.setCurrReadingDate(currDate);
            br.setKwhImport(kwhImport);
            br.setKwhExport(kwhExport);
            br.setKwhSales(kwhSales);
            br.setImportUnits(kwhImport != null ? kwhImport : 0.0);
            br.setExportUnits(kwhExport != null ? kwhExport : 0.0);
            br.setNetUnit(kwhSales != null ? kwhSales : 0.0);
            br.setUnitCost(cust.getUnitRate() != null ? cust.getUnitRate() : 0.0);
            br.setTotalAmount(energyPurchase != null ? energyPurchase : 0.0);
            br.setBillingMode(cust.getExpenseCode() != null ? cust.getExpenseCode().getExpCode() : null);
            br.setUploadHistoryId(uploadId);

            br.setEnergyPurchase(energyPurchase != null ? energyPurchase : 0.0);
            br.setBillSetOff(billSetOff != null ? billSetOff : 0.0);
            br.setRetentionMoney(retentionMoney != null ? retentionMoney : 0.0);
            br.setPayment(payment != null ? payment : 0.0);
            Double paymentSettledVal = row.get("paymentSettled") != null ? ((Number) row.get("paymentSettled")).doubleValue() : 0.0;
            br.setPaymentSettled(paymentSettledVal);
            Double outstandingBalance = row.get("outstandingBalance") != null ? ((Number) row.get("outstandingBalance")).doubleValue() : 0.0;
            br.setOutstandingBalance(outstandingBalance);

            billingToSave.add(br);
        }

        // Save Billing Records for duplicates (O(1) reading date lookup via primaryRowByAccount hash map)
        for (Map<String, Object> row : duplicateDataset) {
            String accountNo = (String) row.get("accountNo");
            Double energyPurchase = row.get("energyPurchase") != null ? ((Number) row.get("energyPurchase")).doubleValue() : 0.0;
            Double billSetOff = row.get("billSetOff") != null ? ((Number) row.get("billSetOff")).doubleValue() : 0.0;
            Double retentionMoney = row.get("retentionMoney") != null ? ((Number) row.get("retentionMoney")).doubleValue() : 0.0;
            Double payment = row.get("payment") != null ? ((Number) row.get("payment")).doubleValue() : 0.0;

            Customer cust = accountNo != null ? processedCustomers.get(accountNo) : null;
            if (cust == null && accountNo != null) {
                cust = existingCustomerHash.get(accountNo.trim());
            }
            if (cust == null) {
                continue;
            }

            String prevReadingDateStr = (String) row.get("prevReadingDate");
            String currReadingDateStr = (String) row.get("currReadingDate");
            if (prevReadingDateStr == null || prevReadingDateStr.isEmpty() || "—".equals(prevReadingDateStr)) {
                Map<String, Object> primaryRow = accountNo != null ? primaryRowByAccount.get(accountNo.trim()) : null;
                if (primaryRow != null) {
                    prevReadingDateStr = (String) primaryRow.get("prevReadingDate");
                    currReadingDateStr = (String) primaryRow.get("currReadingDate");
                }
            }
            LocalDate prevDate = safeParseDate(prevReadingDateStr);
            LocalDate currDate = safeParseDate(currReadingDateStr);

            LocalDate fromDate = prevDate != null ? prevDate : LocalDate.now().withDayOfMonth(1);
            LocalDate toDate = currDate != null ? currDate : LocalDate.now();

            Double kwhImport = row.get("kwhImport") != null ? ((Number) row.get("kwhImport")).doubleValue() : null;
            Double kwhExport = row.get("kwhExport") != null ? ((Number) row.get("kwhExport")).doubleValue() : null;
            Double kwhSales = row.get("kwhSales") != null ? ((Number) row.get("kwhSales")).doubleValue() : null;

            String refNoStr = isNotBlank(cust.getRefNo()) ? cust.getRefNo()
                    : "REF-" + accountNo + "-" + toDate.toString().replace("-", "");

            BillingRecord br = new BillingRecord();
            br.setCustomer(cust);
            br.setRefNo(refNoStr);
            br.setFromDate(fromDate);
            br.setToDate(toDate);
            br.setPrevReadingDate(prevDate);
            br.setCurrReadingDate(currDate);
            br.setKwhImport(kwhImport);
            br.setKwhExport(kwhExport);
            br.setKwhSales(kwhSales);
            br.setImportUnits(kwhImport != null ? kwhImport : 0.0);
            br.setExportUnits(kwhExport != null ? kwhExport : 0.0);
            br.setNetUnit(kwhSales != null ? kwhSales : 0.0);
            br.setUnitCost(cust.getUnitRate() != null ? cust.getUnitRate() : 0.0);
            br.setTotalAmount(energyPurchase != null ? energyPurchase : 0.0);
            br.setBillingMode(cust.getExpenseCode() != null ? cust.getExpenseCode().getExpCode() : null);
            br.setUploadHistoryId(uploadId);

            br.setEnergyPurchase(energyPurchase != null ? energyPurchase : 0.0);
            br.setBillSetOff(billSetOff != null ? billSetOff : 0.0);
            br.setRetentionMoney(retentionMoney != null ? retentionMoney : 0.0);
            br.setPayment(payment != null ? payment : 0.0);
            Double paymentSettledVal = row.get("paymentSettled") != null ? ((Number) row.get("paymentSettled")).doubleValue() : 0.0;
            br.setPaymentSettled(paymentSettledVal);
            Double outstandingBalance = row.get("outstandingBalance") != null ? ((Number) row.get("outstandingBalance")).doubleValue() : 0.0;
            br.setOutstandingBalance(outstandingBalance);

            billingToSave.add(br);
        }

        if (!billingToSave.isEmpty()) {
            billingRecordRepository.saveAll(billingToSave);
        }
        int createdBilling = billingToSave.size();

        uploadHistory.setBillingInserted(createdBilling);
        uploadHistory.setNewCustomers(newCustCount);
        uploadHistoryRepository.save(uploadHistory);

        session.setStage("COMPLETED");
        sessionRepository.save(session);

        cleanupCebStaging(sessionId);
        cleanupMasterStaging(sessionId);
        cleanupNgenStaging(sessionId);
        cleanupNpayStaging(sessionId);
        MAIN_DATA_CACHE.remove(sessionId);
        MAIN_DUP_CACHE.remove(sessionId);
        com.ceb.billing.controllers.DashboardController.invalidateCache();
        if (eventPublisher != null) {
            eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent());
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("sessionId", sessionId);
        result.put("stage", "COMPLETED");
        result.put("billingRecordsCreated", createdBilling);
        result.put("skippedCount", skippedCount);
        result.put("message", String.format("Import complete! %d billing records created.", createdBilling));
        return result;
    }

    private Double parseDouble(Object val) {
        if (val == null) return null;
        if (val instanceof Number) return Double.valueOf(((Number) val).doubleValue());
        try {
            return Double.valueOf(Double.parseDouble(val.toString().trim()));
        } catch (Exception e) {
            return null;
        }
    }
}
