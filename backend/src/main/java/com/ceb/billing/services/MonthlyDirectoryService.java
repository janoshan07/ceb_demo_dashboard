package com.ceb.billing.services;

import com.ceb.billing.entities.BillingUploadStaging;
import com.ceb.billing.entities.Customer;
import com.ceb.billing.entities.ImportSession;
import com.ceb.billing.entities.MonthlyDirectorySnapshot;
import com.ceb.billing.entities.CostCode;
import com.ceb.billing.entities.NetType;
import com.ceb.billing.entities.ExpenseCode;
import com.ceb.billing.repositories.CostCodeRepository;
import com.ceb.billing.repositories.NetTypeRepository;
import com.ceb.billing.repositories.ExpenseCodeRepository;
import com.ceb.billing.repositories.BillingUploadStagingRepository;
import com.ceb.billing.repositories.CustomerRepository;
import com.ceb.billing.repositories.ImportSessionRepository;
import com.ceb.billing.repositories.MonthlyDirectorySnapshotRepository;
import com.ceb.billing.repositories.BillingRecordRepository;
import com.ceb.billing.repositories.UploadHistoryRepository;
import com.ceb.billing.entities.UploadHistory;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Archive/save workflow that runs AFTER a Step 6 (Master Data Comparison) import is approved.
 *
 * It captures the fully approved final dataset (already enriched and held in the import service's
 * main-dataset cache) into a permanent, per-month {@link MonthlyDirectorySnapshot}. Each approved
 * month is stored as a separate row and is never overwritten.
 *
 * This service is purely additive: it only reads the approved dataset and never modifies any
 * validation, merge, comparison, duplicate handling or approval logic.
 */
@Service
@SuppressWarnings({"null", "unchecked"})
public class MonthlyDirectoryService {

    @Autowired
    private MonthlyDirectorySnapshotRepository snapshotRepository;

    @Autowired
    private ImportSessionRepository sessionRepository;

    @Autowired
    private MultiFileImportService multiFileImportService;

    @Autowired
    private CustomerDirectorySyncService customerDirectorySyncService;

    @Autowired
    private BillingUploadStagingRepository stagingRepository;

    @Autowired
    private CustomerRepository customerRepository;

    @Autowired
    private BillingRecordRepository billingRecordRepository;

    @Autowired
    private UploadHistoryRepository uploadHistoryRepository;

    @Autowired(required = false)
    private MonthlyDirectoryHashService monthlyDirectoryHashService;

    @Autowired(required = false)
    private AlertService alertService;

    @Autowired(required = false)
    private CustomerHashIndexService customerHashIndexService;

    @Autowired(required = false)
    private CostCodeRepository costCodeRepository;

    @Autowired(required = false)
    private NetTypeRepository netTypeRepository;

    @Autowired(required = false)
    private ExpenseCodeRepository expenseCodeRepository;

    @Autowired(required = false)
    private org.springframework.context.ApplicationEventPublisher eventPublisher;

    private final ObjectMapper mapper = new ObjectMapper();

    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    /** The 5 fixed Eastern Province divisions every Billing Month is organized into. */
    public static final List<String> DIVISIONS =
            List.of("Ampara", "Batticaloa", "Trincomalee", "Valaichenai", "Kalmunai");

    // Curated, human-readable column set for the archived dataset / Excel export.
    private static final String[][] EXPORT_COLUMNS = {
            {"accountNo", "Account No"},
            {"npayName", "Name"},
            {"customerAddress", "Address"},
            {"refNo", "Ref No"},
            {"mobileNo", "Mobile No"},
            {"solarType", "Solar Type"},
            {"tariffType", "Tariff Type"},
            {"panelCapacity", "Panel Capacity"},
            {"prevReadingDate", "Prev Reading"},
            {"currReadingDate", "Curr Reading"},
            {"ngenNetType", "Net Type"},
            {"kwhImport", "kWh Import"},
            {"kwhExport", "kWh Export"},
            {"kwhSales", "kWh Sales"},
            {"ngenUnitRate", "Unit Rate"},
            {"energyPurchase", "Energy Purchase"},
            {"billSetOff", "Bill Set Off"},
            {"retentionMoney", "Retention Money"},
            {"payment", "Payment"},
            {"outstandingBalance", "Outstanding"},
            {"status", "Status"}
    };

    /**
     * Builds and persists a new monthly snapshot from the approved main-dataset cache. Captures the
     * COMPLETE Step 6 dataset exactly as displayed — including master-only rows, error/warning/
     * duplicate/mismatch records and every merged field — with any Step 6 corrections overlaid
     * (only rows the user explicitly deleted in Step 6 are skipped, as they are no longer shown).
     * Validation results are carried over as-is and never recalculated. Rows changed in Step 6 are
     * flagged {@code step6Corrected} and logged in the snapshot's audit history so corrections stay
     * visible in the directory. Records are stored sorted by Account No ascending.
     */
    @Transactional
    @CacheEvict(value = "canonicalRecords", allEntries = true)
    public Map<String, Object> createSnapshot(Long sessionId, String username, String datasetName,
                                              String billingMonth, String division, String validationSummaryJson,
                                              Map<String, Map<String, Object>> corrections,
                                              boolean isAdmin) throws Exception {
        List<Map<String, Object>> mainDataset = multiFileImportService.getMainDataset(sessionId);
        if (mainDataset == null || mainDataset.isEmpty()) {
            throw new IllegalStateException("No approved dataset found for this session. Approve Step 6 before saving the directory.");
        }

        // Resolve the Month + Division slot: request params first, then the values the import
        // session was bound to when the upload started from the Customer Directory.
        String month = billingMonth != null ? billingMonth.trim() : "";
        String div = division != null ? division.trim() : "";
        ImportSession session = sessionRepository.findById(sessionId).orElse(null);
        if (session != null) {
            if (month.isEmpty() && session.getBillingMonth() != null) month = session.getBillingMonth().trim();
            if (div.isEmpty() && session.getDivision() != null) div = session.getDivision().trim();
        }
        div = canonicalDivision(div);

        List<Map<String, Object>> finalData = new ArrayList<>();
        Map<Map<String, Object>, Object[]> correctionInfo = new IdentityHashMap<>(); // finalRow -> {corr, statusBefore}
        for (Map<String, Object> row : mainDataset) {
            String accountNo = row.get("accountNo") != null ? String.valueOf(row.get("accountNo")) : null;
            String rowNumStr = String.valueOf(row.get("rowNum"));

            Map<String, Object> corr = null;
            if (corrections != null) {
                if (corrections.containsKey(rowNumStr)) corr = corrections.get(rowNumStr);
                else if (accountNo != null && corrections.containsKey(accountNo)) corr = corrections.get(accountNo);
            }
            if (corr != null && (Boolean.TRUE.equals(corr.get("deleted")) || "true".equals(String.valueOf(corr.get("deleted"))))) {
                // Skip manually rejected record from Customer Directory snapshot
                continue;
            }

            Map<String, Object> finalRow = new LinkedHashMap<>(row);
            if (corr != null) {
                finalRow.putAll(corr);
                finalRow.put("step6Corrected", true);
                correctionInfo.put(finalRow, new Object[]{corr, strVal(row.get("status"))});
            }
            boolean isRejected = "REJECTED".equalsIgnoreCase(strVal(finalRow.get("status"))) || Boolean.TRUE.equals(finalRow.get("rejected"));
            if (isRejected) {
                // Skip master-only rejected record from Customer Directory snapshot
                continue;
            }
            if (!div.isEmpty()) {
                finalRow.put("division", div);
                finalRow.put("snapshotDivision", div);
            }
            if (!month.isEmpty()) {
                finalRow.put("billingMonth", month);
            }
            finalData.add(finalRow);
        }

        // Directory display order: Account No ascending (numeric-aware).
        finalData.sort(Comparator.comparing(r -> accountSortKey(r.get("accountNo"))));

        String name = datasetName != null ? datasetName.trim() : "";
        if (name.isEmpty()) {
            name = defaultName(month, div);
        }

        // Each Month + Division slot holds exactly one dataset: re-uploading a division replaces
        // its previous snapshot, while every other month/division stays untouched.
        if (!month.isEmpty() && !div.isEmpty()) {
            snapshotRepository.deleteAll(
                    snapshotRepository.findByBillingMonthIgnoreCaseAndDivisionIgnoreCase(month, div));
        }

        MonthlyDirectorySnapshot snap = new MonthlyDirectorySnapshot();
        snap.setDatasetName(name);
        snap.setBillingMonth(!month.isEmpty() ? month : null);
        snap.setDivision(!div.isEmpty() ? div : null);
        snap.setApprovedBy(username);
        snap.setTotalRecords(finalData.size());
        snap.setStatus(isAdmin ? "APPROVED" : "PENDING_APPROVAL");
        snap.setSessionId(sessionId);
        snap.setFinalDataJson(mapper.writeValueAsString(finalData));
        // Prefer the Step 6-provided summary (exact saved results); fall back to counting the stored rows.
        snap.setValidationSummary(validationSummaryJson != null && !validationSummaryJson.trim().isEmpty()
                ? validationSummaryJson
                : mapper.writeValueAsString(computeSummary(finalData)));

        // Step 6 corrections become the snapshot's initial audit history entries, so the
        // "Edit / Approval History" view shows what was corrected before approval.
        // Single-pass batch append to avoid repeated O(N^2) JSON deserialization and serialization in a loop.
        if (!correctionInfo.isEmpty()) {
            List<Map<String, Object>> log = parseJsonArray(snap.getAuditLogJson());
            for (int i = 0; i < finalData.size(); i++) {
                Map<String, Object> rec = finalData.get(i);
                Object[] info = correctionInfo.get(rec);
                if (info == null) continue;
                Map<String, Object> changes = new LinkedHashMap<>((Map<String, Object>) info[0]);
                changes.remove("deleted");
                Map<String, Object> entry = new LinkedHashMap<>();
                entry.put("timestamp", java.time.LocalDateTime.now().format(TS));
                entry.put("user", username);
                entry.put("action", "STEP6_CORRECTION");
                entry.put("recordIndex", i);
                entry.put("accountNo", rec.get("accountNo"));
                entry.put("statusBefore", (String) info[1]);
                entry.put("statusAfter", strVal(rec.get("status")));
                entry.put("changes", changes);
                log.add(0, entry);
            }
            snap.setAuditLogJson(mapper.writeValueAsString(log));
        }

        snap = snapshotRepository.save(snap);
        // If this snapshot is immediately approved (Admin save), push its records into the
        // permanent Customer Directory right away so both directories stay in sync.
        if ("APPROVED".equals(snap.getStatus())) {
            customerDirectorySyncService.syncSnapshotStrict(snap);
        }
        if (monthlyDirectoryHashService != null) {
            MonthlyDirectorySnapshot savedSnapshot = snap;
            afterCommit(() -> monthlyDirectoryHashService.putSnapshot(savedSnapshot, finalData,
                    computeSummary(finalData), parseJsonArray(savedSnapshot.getAuditLogJson())));
        }
        if (eventPublisher != null) {
            afterCommit(() -> eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent()));
        }
        return toMetadata(snap);
    }

    /**
     * Approves a monthly directory snapshot (Admin action).
     * Marks the snapshot as APPROVED, sets approvedBy to the Admin's username, and automatically
     * syncs all customer details contained in the dataset into the permanent Customer Directory.
     */
    @Transactional
    @CacheEvict(value = "canonicalRecords", allEntries = true)
    public Map<String, Object> approveSnapshot(Long id, String adminUsername) {
        MonthlyDirectorySnapshot s = snapshotRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new IllegalArgumentException("Directory snapshot not found: " + id));
        if ("APPROVED".equalsIgnoreCase(strVal(s.getStatus()))) {
            throw new IllegalStateException("Directory snapshot " + id + " is already approved");
        }
        // Sync first while the existing transaction is active. Any parse, row, or database
        // failure aborts the transaction before the snapshot can become APPROVED.
        customerDirectorySyncService.syncSnapshotStrict(s);
        s.setStatus("APPROVED");
        s.setApprovedBy(adminUsername);
        s.setApprovalDate(java.time.LocalDateTime.now());
        s = snapshotRepository.save(s);
        if (monthlyDirectoryHashService != null) {
            MonthlyDirectorySnapshot savedSnapshot = s;
            afterCommit(() -> monthlyDirectoryHashService.updateMetadata(savedSnapshot.getId(), savedSnapshot.getDatasetName(),
                    savedSnapshot.getStatus(), savedSnapshot.getApprovedBy(), savedSnapshot.getApprovalDate()));
        }

        if (eventPublisher != null) {
            afterCommit(() -> eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent()));
        }

        return toMetadata(s);
    }

    /** Lists all archived months (metadata only — the heavy dataset JSON is not included). */
    public List<Map<String, Object>> listSnapshots() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (MonthlyDirectorySnapshot s : snapshotRepository.findAllByOrderByCreatedDateDesc()) {
            out.add(toMetadata(s));
        }
        return out;
    }

    /**
     * Billing-month overview for the Division-based Customer Directory. Groups every snapshot by
     * Billing Month and reports the 5 fixed Eastern Province divisions per month with their status
     * (NOT_UPLOADED / PENDING / APPROVED), record counts, last-updated time and overall monthly
     * progress. A month is automatically marked completed once all 5 divisions are APPROVED.
     * Snapshots saved before the division redesign (no month/division) are returned separately so
     * nothing archived is ever hidden.
     */
    public Map<String, Object> listMonths() {
        if (monthlyDirectoryHashService != null && monthlyDirectoryHashService.isReady()) {
            Map<String, Object> cachedOverview = monthlyDirectoryHashService.getCachedMonthsOverview();
            if (cachedOverview != null) {
                return cachedOverview;
            }
        }

        Map<String, List<MonthlyDirectorySnapshot>> byMonth = new LinkedHashMap<>();
        List<Map<String, Object>> unassigned = new ArrayList<>();

        for (MonthlyDirectorySnapshot s : snapshotRepository.findAllByOrderByCreatedDateDesc()) {
            String month = s.getBillingMonth() != null ? s.getBillingMonth().trim() : "";
            if (month.isEmpty()) {
                unassigned.add(toMetadata(s));
                continue;
            }
            byMonth.computeIfAbsent(monthKey(month), k -> new ArrayList<>()).add(s);
        }

        List<Map<String, Object>> months = new ArrayList<>();
        Set<String> approvedAccounts = new HashSet<>();

        for (List<MonthlyDirectorySnapshot> snaps : byMonth.values()) {
            String label = snaps.get(0).getBillingMonth().trim();

            // One slot per fixed division; snapshots with an unknown division stay visible too.
            Map<String, MonthlyDirectorySnapshot> byDivision = new LinkedHashMap<>();
            List<Map<String, Object>> otherDatasets = new ArrayList<>();
            Set<String> monthAccounts = new HashSet<>();
            for (MonthlyDirectorySnapshot s : snaps) {
                String div = canonicalDivision(s.getDivision());
                if (DIVISIONS.contains(div)) {
                    // Newest snapshot wins the slot (list is already newest-first).
                    byDivision.putIfAbsent(div, s);
                } else {
                    otherDatasets.add(toMetadata(s));
                    Set<String> accounts = snapshotAccounts(s);
                    monthAccounts.addAll(accounts);
                    if ("APPROVED".equalsIgnoreCase(strVal(s.getStatus()))) {
                        approvedAccounts.addAll(accounts);
                    }
                }
            }

            List<Map<String, Object>> divisions = new ArrayList<>();
            int approvedCount = 0, uploadedCount = 0;
            java.time.LocalDateTime lastUpdated = null;
            for (String div : DIVISIONS) {
                MonthlyDirectorySnapshot s = byDivision.get(div);
                Map<String, Object> d = new LinkedHashMap<>();
                d.put("division", div);
                if (s == null) {
                    d.put("status", "NOT_UPLOADED");
                    d.put("totalRecords", 0);
                    d.put("uniqueCustomers", 0);
                    d.put("lastUpdated", null);
                    d.put("snapshotId", null);
                    d.put("datasetName", null);
                } else {
                    boolean approved = "APPROVED".equals(s.getStatus());
                    if (approved) approvedCount++;
                    uploadedCount++;
                    Set<String> divisionAccounts = snapshotAccounts(s);
                    monthAccounts.addAll(divisionAccounts);
                    if (approved) {
                        approvedAccounts.addAll(divisionAccounts);
                    }
                    java.time.LocalDateTime updated = s.getApprovalDate() != null ? s.getApprovalDate() : s.getCreatedDate();
                    if (updated != null && (lastUpdated == null || updated.isAfter(lastUpdated))) lastUpdated = updated;
                    d.put("status", approved ? "APPROVED" : "PENDING");
                    d.put("totalRecords", s.getTotalRecords() != null ? s.getTotalRecords() : 0);
                    d.put("uniqueCustomers", divisionAccounts.size());
                    d.put("lastUpdated", updated != null ? updated.format(TS) : null);
                    d.put("snapshotId", s.getId());
                    d.put("datasetName", s.getDatasetName());
                    d.put("approvedBy", s.getApprovedBy());
                }
                divisions.add(d);
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("billingMonth", label);
            m.put("divisions", divisions);
            m.put("divisionCount", DIVISIONS.size());
            m.put("uploadedCount", uploadedCount);
            m.put("approvedCount", approvedCount);
            m.put("totalRecords", monthAccounts.size());
            m.put("uniqueCustomers", monthAccounts.size());
            m.put("lastUpdated", lastUpdated != null ? lastUpdated.format(TS) : null);
            m.put("completed", approvedCount == DIVISIONS.size());
            m.put("otherDatasets", otherDatasets);
            months.add(m);
        }

        // Newest billing month first (unparseable labels sink to the bottom, keeping insert order).
        months.sort(Comparator.comparing(
                (Map<String, Object> m) -> parseMonthLabel((String) m.get("billingMonth")),
                Comparator.nullsLast(Comparator.reverseOrder())));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("divisions", DIVISIONS);
        out.put("months", months);
        out.put("unassigned", unassigned);
        out.put("allCustomersCount", approvedAccounts.size());

        if (monthlyDirectoryHashService != null) {
            monthlyDirectoryHashService.setCachedMonthsOverview(out);
        }
        return out;
    }

    /** Case-insensitive grouping key so "july 2026" and "July 2026" land in the same month. */
    private String monthKey(String label) {
        return label.trim().toLowerCase(Locale.ENGLISH);
    }

    private Set<String> snapshotAccounts(MonthlyDirectorySnapshot snapshot) {
        if (snapshot == null) return Collections.emptySet();
        Long snapId = snapshot.getId();
        if (snapId != null && monthlyDirectoryHashService != null) {
            Set<String> cached = monthlyDirectoryHashService.getAccountNumbers(snapId);
            if (cached != null) return cached;
        }
        Set<String> accounts = new HashSet<>();
        for (Map<String, Object> row : parseJsonArray(snapshot.getFinalDataJson())) {
            if ("REJECTED".equalsIgnoreCase(strVal(row.get("status"))) || Boolean.TRUE.equals(row.get("rejected"))) continue;
            Object accountNo = row.get("accountNo");
            if (accountNo == null) continue;
            String normalized = String.valueOf(accountNo).trim().toUpperCase(Locale.ROOT);
            if (!normalized.isEmpty()) accounts.add(normalized);
        }
        if (snapId != null && monthlyDirectoryHashService != null) {
            monthlyDirectoryHashService.putAccountNumbers(snapId, accounts);
        }
        return accounts;
    }

    private void afterCommit(Runnable action) {
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                    new org.springframework.transaction.support.TransactionSynchronization() {
                        @Override public void afterCommit() { action.run(); }
                    });
        } else {
            action.run();
        }
    }

    /** Parses labels like "July 2026" for sorting; returns null when the label is free-form. */
    private java.time.YearMonth parseMonthLabel(String label) {
        if (label == null) return null;
        try {
            return java.time.YearMonth.parse(label.trim(),
                    DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH));
        } catch (Exception e) {
            return null;
        }
    }

    /** Returns one snapshot including the parsed final dataset and validation summary. */
    public Map<String, Object> getSnapshot(Long id) throws Exception {
        if (monthlyDirectoryHashService != null && monthlyDirectoryHashService.isCached(id)) {
            return monthlyDirectoryHashService.getSnapshot(id);
        }
        MonthlyDirectorySnapshot s = snapshotRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Directory snapshot not found: " + id));
        Map<String, Object> out = toMetadata(s);

        List<Map<String, Object>> records = parseJsonArray(s.getFinalDataJson());
        if (records.isEmpty()) {
            records = fetchFallbackRecords(s);
            if (!records.isEmpty()) {
                try {
                    s.setFinalDataJson(mapper.writeValueAsString(records));
                    s.setTotalRecords(records.size());
                    s.setValidationSummary(mapper.writeValueAsString(computeSummary(records)));
                    snapshotRepository.save(s);
                } catch (Exception e) {
                    System.err.println("MonthlyDirectoryService: failed to persist fallback records: " + e.getMessage());
                }
            }
        }

        // Filter out rejected records for backward compatibility / double safety
        List<Map<String, Object>> filteredRecords = new ArrayList<>();
        for (Map<String, Object> r : records) {
            boolean isRejected = "REJECTED".equalsIgnoreCase(strVal(r.get("status"))) || Boolean.TRUE.equals(r.get("rejected"));
            if (!isRejected) {
                filteredRecords.add(r);
            }
        }
        records = filteredRecords;

        Map<String, Object> summary = computeSummary(records);

        out.put("validationSummary", summary);
        out.put("records", records);
        out.put("totalRecords", records.size());
        out.put("uniqueCustomers", snapshotAccounts(s).size());
        List<Map<String, Object>> auditLog = parseJsonArray(s.getAuditLogJson());
        out.put("auditLog", auditLog);

        if (monthlyDirectoryHashService != null) {
            monthlyDirectoryHashService.putSnapshot(s, records, summary, auditLog);
        }
        return out;
    }

    private List<Map<String, Object>> fetchFallbackRecords(MonthlyDirectorySnapshot s) {
        List<Map<String, Object>> records = new ArrayList<>();
        // 1. Try fetching main dataset from session if sessionId is present
        if (s.getSessionId() != null) {
            try {
                List<Map<String, Object>> mainDataset = multiFileImportService.getMainDataset(s.getSessionId());
                if (mainDataset != null && !mainDataset.isEmpty()) {
                    return mainDataset;
                }
            } catch (Exception e) {
                System.err.println("MonthlyDirectoryService: multiFileImportService lookup failed: " + e.getMessage());
            }

            // 2. Try fetching staging rows by uploadBatchId
            try {
                List<BillingUploadStaging> stagingRows = stagingRepository.findByUploadBatchId(s.getSessionId());
                if (stagingRows != null && !stagingRows.isEmpty()) {
                    Map<String, Map<String, Object>> grouped = new LinkedHashMap<>();
                    for (BillingUploadStaging row : stagingRows) {
                        Map<String, Object> data = parseJsonObject(row.getRawJson());
                        if (data == null || data.isEmpty()) continue;
                        String acc = data.get("accountNo") != null ? String.valueOf(data.get("accountNo")).trim()
                                : ("__row_" + row.getStagingId());
                        Map<String, Object> map = grouped.computeIfAbsent(acc, k -> new LinkedHashMap<>());
                        map.putAll(data);
                        if (row.getValidationStatus() != null) map.put("status", row.getValidationStatus());
                    }
                    records.addAll(grouped.values());
                    if (!records.isEmpty()) return records;
                }
            } catch (Exception e) {
                System.err.println("MonthlyDirectoryService: staging lookup failed: " + e.getMessage());
            }
        }

        // 3. Try fetching from Customer in-memory Hash Index first (O(1) memory lookup)
        try {
            String targetDiv = canonicalDivision(s.getDivision());
            if (customerHashIndexService != null && customerHashIndexService.isReady()) {
                for (Map<String, Object> dto : customerHashIndexService.getAllCachedDtos()) {
                    String div = String.valueOf(dto.get("division"));
                    String branch = String.valueOf(dto.get("branchCode"));
                    if (targetDiv == null || targetDiv.isEmpty() || targetDiv.equalsIgnoreCase(div) || targetDiv.equalsIgnoreCase(branch)) {
                        Map<String, Object> map = new LinkedHashMap<>(dto);
                        map.put("npayName", dto.get("customerName"));
                        map.put("status", dto.get("validationStatus") != null ? dto.get("validationStatus") : "APPROVED");
                        records.add(map);
                    }
                }
                if (!records.isEmpty()) return records;
            }
            List<Customer> customers = customerRepository.findAll();
            if (customers != null && !customers.isEmpty()) {
                targetDiv = canonicalDivision(s.getDivision());
                for (Customer c : customers) {
                    if (targetDiv == null || targetDiv.isEmpty() || targetDiv.equalsIgnoreCase(c.getDivision()) || targetDiv.equalsIgnoreCase(c.getBranchCode())) {
                        Map<String, Object> map = new LinkedHashMap<>();
                        map.put("accountNo", c.getAccountNo());
                        map.put("customerName", c.getCustomerName());
                        map.put("npayName", c.getCustomerName());
                        map.put("customerAddress", c.getCustomerAddress());
                        map.put("refNo", c.getRefNo());
                        map.put("mobileNo", c.getMobileNo());
                        map.put("solarType", c.getSolarType());
                        map.put("panelCapacity", c.getPanelCapacity());
                        map.put("agreementDate", c.getAgreementDate());
                        map.put("bankCode", c.getBankCode());
                        map.put("branchCode", c.getBranchCode());
                        map.put("bankAccountNo", c.getBankAccountNo());
                        map.put("unitRate", c.getUnitRate());
                        map.put("status", c.getValidationStatus() != null ? c.getValidationStatus() : "APPROVED");
                        records.add(map);
                    }
                }
            }
        } catch (Exception e) {
            System.err.println("MonthlyDirectoryService: customer repository fallback failed: " + e.getMessage());
        }

        return records;
    }

    /** Returns just the audit history (newest first) for one snapshot. */
    public List<Map<String, Object>> getAuditLog(Long id) throws Exception {
        MonthlyDirectorySnapshot s = snapshotRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Directory snapshot not found: " + id));
        return parseJsonArray(s.getAuditLogJson());
    }

    /**
     * Applies a user edit to ONE record inside an archived snapshot and, optionally, revalidates and/or
     * approves that single record. This is the post-Step-6 "working area": every change is recorded in
     * the snapshot's audit history and the snapshot's validation summary is refreshed. No other record
     * is touched and no validation issue is auto-removed or auto-corrected.
     *
     * @param revalidate    when true, re-runs the same validation rules on this record only
     * @param approveRecord when true, marks this single record as approved (by {@code username})
     */
    @Transactional
    public Map<String, Object> updateRecord(Long id, int recordIndex, Map<String, Object> updatedFields,
                                            boolean revalidate, boolean approveRecord, String username) throws Exception {
        MonthlyDirectorySnapshot s = snapshotRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Directory snapshot not found: " + id));
        List<Map<String, Object>> records = parseJsonArray(s.getFinalDataJson());
        if (recordIndex < 0 || recordIndex >= records.size()) {
            throw new IllegalArgumentException("Record index out of range: " + recordIndex);
        }
        Map<String, Object> record = records.get(recordIndex);

        // Capture the field-level before/after values for the audit trail.
        Map<String, Object> changes = new LinkedHashMap<>();
        String statusBefore = strVal(record.get("status"));
        if (updatedFields != null) {
            for (Map.Entry<String, Object> e : updatedFields.entrySet()) {
                Object oldV = record.get(e.getKey());
                Object newV = e.getValue();
                if (!Objects.equals(strVal(oldV), strVal(newV))) {
                    Map<String, Object> ch = new LinkedHashMap<>();
                    ch.put("from", oldV);
                    ch.put("to", newV);
                    changes.put(e.getKey(), ch);
                }
                record.put(e.getKey(), newV);
            }
        }

        String action = changes.isEmpty() ? "VIEW" : "EDIT";
        // Flag edited records so the directory's "Corrections" card can filter them.
        if (!changes.isEmpty()) record.put("correctedInDirectory", true);
        if (revalidate) {
            multiFileImportService.revalidateDirectoryRecord(record);
            action = "REVALIDATE";
        }
        if (approveRecord) {
            record.put("recordApproved", true);
            record.put("recordApprovedBy", username);
            record.put("recordApprovedAt", java.time.LocalDateTime.now().format(TS));
            action = "APPROVE";
        }
        String statusAfter = strVal(record.get("status"));

        records.set(recordIndex, record);
        s.setFinalDataJson(mapper.writeValueAsString(records));
        s.setValidationSummary(mapper.writeValueAsString(computeSummary(records)));
        appendAudit(s, username, action, record, recordIndex, changes, statusBefore, statusAfter);
        snapshotRepository.save(s);

        // Keep the Customer Directory in step with edits made to an already-approved month.
        if ("APPROVED".equals(s.getStatus()) && !changes.isEmpty()) {
            try {
                customerDirectorySyncService.upsertCustomer(record, s.getDivision());
            } catch (Exception e) {
                System.err.println("Customer Directory sync failed for edited record in snapshot "
                        + s.getId() + ": " + e.getMessage());
            }
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("recordIndex", recordIndex);
        out.put("record", record);
        out.put("validationSummary", computeSummary(records));
        List<Map<String, Object>> auditLog = parseJsonArray(s.getAuditLogJson());
        out.put("auditLog", auditLog);

        if (monthlyDirectoryHashService != null) {
            monthlyDirectoryHashService.updateRecord(id, recordIndex, record, (Map<String, Object>) out.get("validationSummary"), auditLog);
        }
        if (eventPublisher != null) {
            eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent());
        }
        return out;
    }

    /** Renames a snapshot. Updates ONLY the dataset name — customer records are never touched. */
    @Transactional
    public Map<String, Object> rename(Long id, String newName) {
        if (newName == null || newName.trim().isEmpty()) {
            throw new IllegalArgumentException("Dataset name cannot be empty.");
        }
        MonthlyDirectorySnapshot s = snapshotRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Directory snapshot not found: " + id));
        s.setDatasetName(newName.trim());
        s = snapshotRepository.save(s);
        if (monthlyDirectoryHashService != null) {
            monthlyDirectoryHashService.updateMetadata(s.getId(), s.getDatasetName(), s.getStatus(), s.getApprovedBy(), s.getApprovalDate());
        }
        if (eventPublisher != null) {
            eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent());
        }
        AlertService.clearOrphanCountCache();
        return toMetadata(s);
    }

    /** Permanently deletes one archived month (manual deletion only). */
    @Transactional
    public void delete(Long id) {
        if (!snapshotRepository.existsById(id)) {
            throw new IllegalArgumentException("Directory snapshot not found: " + id);
        }
        snapshotRepository.deleteById(id);
        if (monthlyDirectoryHashService != null) {
            monthlyDirectoryHashService.evict(id);
        }
        if (eventPublisher != null) {
            eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent());
        }
        AlertService.clearOrphanCountCache();
    }

    @Transactional
    public void deleteSnapshotAndSync(Long id) throws Exception {
        MonthlyDirectorySnapshot snap = snapshotRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Directory snapshot not found: " + id));

        // 1. Get all customer account numbers (O(1) from in-memory hash cache if available, fallback to JSON)
        Set<String> accountNumbers = new HashSet<>();
        Map<String, Object> cachedDto = monthlyDirectoryHashService != null ? monthlyDirectoryHashService.getSnapshot(id) : null;
        if (cachedDto != null && cachedDto.get("records") instanceof List) {
            List<Map<String, Object>> cachedRecs = (List<Map<String, Object>>) cachedDto.get("records");
            for (Map<String, Object> r : cachedRecs) {
                String acc = r.get("accountNo") != null ? String.valueOf(r.get("accountNo")).trim() : null;
                if (acc != null && !acc.isEmpty()) accountNumbers.add(acc);
            }
        } else {
            List<Map<String, Object>> records = parseJsonArray(snap.getFinalDataJson());
            for (Map<String, Object> r : records) {
                String acc = r.get("accountNo") != null ? String.valueOf(r.get("accountNo")).trim() : null;
                if (acc != null && !acc.isEmpty()) accountNumbers.add(acc);
            }
        }

        // 2. Find and delete associated BillingRecords and UploadHistory (bulk delete)
        UploadHistory history = findUploadHistoryForSnapshot(snap);
        if (history != null) {
            billingRecordRepository.deleteByUploadHistoryId(history.getId());
            uploadHistoryRepository.delete(history);
        }

        // 3. Delete the snapshot and evict from in-memory hash cache
        snapshotRepository.delete(snap);
        if (monthlyDirectoryHashService != null) {
            monthlyDirectoryHashService.evict(id);
        }

        if (accountNumbers.isEmpty()) {
            AlertService.clearOrphanCountCache();
        com.ceb.billing.controllers.DashboardController.invalidateCache();
            return;
        }

        // 4. Update or delete Customer profiles in Customer Directory using HASHING:
        // Pre-build a Fallback Map across other approved snapshots in a SINGLE pass using O(1) in-memory hash maps
        List<MonthlyDirectorySnapshot> otherApprovedSnaps = snapshotRepository.findByStatusOrderByCreatedDateDesc("APPROVED");
        Map<String, Map<String, Object>> fallbackRecords = new HashMap<>();
        Map<String, String> fallbackDivisions = new HashMap<>();

        for (MonthlyDirectorySnapshot otherSnap : otherApprovedSnaps) {
            if (otherSnap.getId().equals(id)) continue;
            Long otherId = otherSnap.getId();
            String otherDivision = otherSnap.getDivision();

            Map<String, Map<String, Object>> otherAccMap = monthlyDirectoryHashService != null
                    ? monthlyDirectoryHashService.getRecordsMap(otherId) : null;

            if (otherAccMap != null) {
                for (String accNo : accountNumbers) {
                    if (!fallbackRecords.containsKey(accNo) && otherAccMap.containsKey(accNo)) {
                        fallbackRecords.put(accNo, otherAccMap.get(accNo));
                        fallbackDivisions.put(accNo, otherDivision);
                    }
                }
            } else {
                List<Map<String, Object>> otherRecs = parseJsonArray(otherSnap.getFinalDataJson());
                for (Map<String, Object> r : otherRecs) {
                    String acc = r.get("accountNo") != null ? String.valueOf(r.get("accountNo")).trim() : "";
                    if (accountNumbers.contains(acc) && !fallbackRecords.containsKey(acc)) {
                        fallbackRecords.put(acc, r);
                        fallbackDivisions.put(acc, otherDivision);
                    }
                }
            }

            if (fallbackRecords.size() == accountNumbers.size()) {
                break; // All candidate customers found their latest historical fallback!
            }
        }

        // Pre-load reference tables once into HashMaps for O(1) attribute lookup
        Map<String, NetType> netTypeHash = new HashMap<>();
        if (netTypeRepository != null) {
            try {
                for (NetType nt : netTypeRepository.findAll()) {
                    if (nt.getName() != null) netTypeHash.put(nt.getName().trim().toLowerCase(), nt);
                }
            } catch (Exception ignored) {}
        }

        Map<String, CostCode> costCodeHash = new HashMap<>();
        if (costCodeRepository != null) {
            try {
                for (CostCode cc : costCodeRepository.findAll()) {
                    if (cc.getCostCode() != null) costCodeHash.put(cc.getCostCode().trim().toLowerCase(), cc);
                    costCodeHash.put(String.valueOf(cc.getId()), cc);
                }
            } catch (Exception ignored) {}
        }

        Map<String, ExpenseCode> expenseCodeHash = new HashMap<>();
        if (expenseCodeRepository != null) {
            try {
                for (ExpenseCode ec : expenseCodeRepository.findAll()) {
                    if (ec.getExpCode() != null) expenseCodeHash.put(ec.getExpCode().trim().toLowerCase(), ec);
                    if (ec.getExp() != null) expenseCodeHash.put(ec.getExp().trim().toLowerCase(), ec);
                    expenseCodeHash.put(String.valueOf(ec.getId()), ec);
                }
            } catch (Exception ignored) {}
        }

        // Pre-load all candidate customer entities in ONE batch query
        Map<String, Customer> customerHash = new HashMap<>();
        customerRepository.findAllById(accountNumbers).forEach(c -> {
            if (c.getAccountNo() != null) customerHash.put(c.getAccountNo().trim(), c);
        });

        // Pre-calculate remaining billing records in ONE query for accounts without fallback
        Set<String> noFallbackAccounts = new HashSet<>(accountNumbers);
        noFallbackAccounts.removeAll(fallbackRecords.keySet());

        Map<String, Long> remainingBillsHash = new HashMap<>();
        if (!noFallbackAccounts.isEmpty()) {
            try {
                List<Object[]> counts = billingRecordRepository.countByCustomerAccountNos(noFallbackAccounts);
                for (Object[] row : counts) {
                    if (row != null && row.length >= 2 && row[0] != null && row[1] != null) {
                        remainingBillsHash.put(String.valueOf(row[0]).trim(), ((Number) row[1]).longValue());
                    }
                }
            } catch (Exception e) {
                for (String noFallAcc : noFallbackAccounts) {
                    remainingBillsHash.put(noFallAcc, billingRecordRepository.countByCustomerAccountNo(noFallAcc));
                }
            }
        }

        List<Customer> customersToSave = new ArrayList<>();
        List<Customer> customersToDelete = new ArrayList<>();

        for (String accNo : accountNumbers) {
            Map<String, Object> fallbackRecord = fallbackRecords.get(accNo);
            if (fallbackRecord != null) {
                Customer c = customerHash.get(accNo);
                if (c == null) {
                    c = new Customer();
                    c.setAccountNo(accNo);
                    customerHash.put(accNo, c);
                }
                customerDirectorySyncService.populateCustomerFields(c, fallbackRecord, fallbackDivisions.get(accNo),
                        netTypeHash, costCodeHash, expenseCodeHash);
                customersToSave.add(c);
            } else {
                long remainingBills = remainingBillsHash.getOrDefault(accNo, 0L);
                Customer c = customerHash.get(accNo);
                if (c != null) {
                    if (remainingBills == 0) {
                        customersToDelete.add(c);
                    } else {
                        c.setDirectoryJson(null);
                        customersToSave.add(c);
                    }
                }
            }
        }

        if (!customersToSave.isEmpty()) {
            customerRepository.saveAll(customersToSave);
        }
        if (!customersToDelete.isEmpty()) {
            customerRepository.deleteAll(customersToDelete);
        }

        if (customerHashIndexService != null) {
            customersToDelete.forEach(c -> customerHashIndexService.evict(c.getAccountNo()));
            customersToSave.forEach(customerHashIndexService::putOrUpdate);
        }

        if (eventPublisher != null) {
            eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent());
        }

        // Resolve open alerts for accounts that no longer exist in any approved snapshot
        if (alertService != null && !noFallbackAccounts.isEmpty()) {
            String actor = "System";
            try {
                org.springframework.security.core.Authentication auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
                if (auth != null && auth.getName() != null) actor = auth.getName();
            } catch (Exception ignored) {}
            for (String noFallAcc : noFallbackAccounts) {
                alertService.resolveAlertsForRemovedCustomer(noFallAcc, actor);
            }
        }

        AlertService.clearOrphanCountCache();
        com.ceb.billing.controllers.DashboardController.invalidateCache();
    }

    private UploadHistory findUploadHistoryForSnapshot(MonthlyDirectorySnapshot snap) {
        if (snap.getSessionId() == null) return null;
        String sessionStr = "Session " + snap.getSessionId();
        List<UploadHistory> histories = uploadHistoryRepository.findAll();
        for (UploadHistory h : histories) {
            if (h.getFilename() != null && h.getFilename().contains(sessionStr)) {
                return h;
            }
        }
        return null;
    }

    public MonthlyDirectorySnapshot getSnapshotEntity(Long id) {
        return snapshotRepository.findById(id).orElse(null);
    }

    /**
     * Builds an .xlsx export of the archived final Customer Directory data.
     * Uses streaming SXSSFWorkbook (100 row window) and calibrated fixed column widths
     * to eliminate heap memory spikes and O(N*cols) autoSizeColumn latency.
     */
    public byte[] buildExcel(Long id) throws Exception {
        MonthlyDirectorySnapshot s = snapshotRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Directory snapshot not found: " + id));
        List<Map<String, Object>> records = parseJsonArray(s.getFinalDataJson());

        int estimatedSize = Math.max(8192, records.size() * 250 + 8192);

        try (SXSSFWorkbook wb = new SXSSFWorkbook(100);
             ByteArrayOutputStream bos = new ByteArrayOutputStream(estimatedSize)) {
            Sheet sheet = wb.createSheet("Customer Directory");

            CellStyle headerStyle = wb.createCellStyle();
            Font headerFont = wb.createFont();
            headerFont.setBold(true);
            headerStyle.setFont(headerFont);

            Row header = sheet.createRow(0);
            for (int c = 0; c < EXPORT_COLUMNS.length; c++) {
                Cell cell = header.createCell(c);
                cell.setCellValue(EXPORT_COLUMNS[c][1]);
                cell.setCellStyle(headerStyle);
            }

            int r = 1;
            for (Map<String, Object> row : records) {
                Row excelRow = sheet.createRow(r++);
                for (int c = 0; c < EXPORT_COLUMNS.length; c++) {
                    Object val = row.get(EXPORT_COLUMNS[c][0]);
                    excelRow.createCell(c).setCellValue(cellString(val));
                }
            }

            // Calibrated fixed column widths (in 1/256th character units)
            // Replaces O(n*cols) autoSizeColumn which takes seconds on 7500+ rows
            int[] colWidths = {
                3600, // Account No
                7000, // Name
                9000, // Address
                3600, // Ref No
                3400, // Mobile No
                3400, // Solar Type
                3200, // Tariff Type
                3200, // Panel Capacity
                3200, // Prev Reading
                3200, // Curr Reading
                3000, // Net Type
                3000, // kWh Import
                3000, // kWh Export
                3000, // kWh Sales
                2800, // Unit Rate
                3800, // Energy Purchase
                3200, // Bill Set Off
                3200, // Retention Money
                3800, // Payment
                3800, // Outstanding
                3000  // Status
            };
            for (int c = 0; c < EXPORT_COLUMNS.length; c++) {
                sheet.setColumnWidth(c, c < colWidths.length ? colWidths[c] : 3500);
            }

            wb.write(bos);
            wb.dispose(); // Delete temporary streaming disk files
            return bos.toByteArray();
        }
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /** Numeric-aware sort key so e.g. account "9" orders before "10" and before "100". */
    private String accountSortKey(Object acc) {
        String s = acc == null ? "" : String.valueOf(acc).trim();
        if (s.matches("\\d+")) {
            return String.format("%030d", new java.math.BigInteger(s));
        }
        return s;
    }

    private String defaultName(String billingMonth, String division) {
        String month = billingMonth != null ? billingMonth.trim() : "";
        String div = division != null ? division.trim() : "";
        if (!month.isEmpty() && !div.isEmpty()) {
            return month + " \u2013 " + div + " Billing";
        }
        if (!month.isEmpty()) {
            return month + " Billing";
        }
        return "Customer Directory " + java.time.LocalDate.now();
    }

    /** Folds free-typed division names onto the fixed 5-division list (case-insensitive). */
    private String canonicalDivision(String division) {
        if (division == null) return "";
        String d = division.trim();
        for (String known : DIVISIONS) {
            if (known.equalsIgnoreCase(d)) return known;
        }
        return d;
    }

    private Map<String, Object> toMetadata(MonthlyDirectorySnapshot s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", s.getId());
        m.put("datasetName", s.getDatasetName());
        m.put("billingMonth", s.getBillingMonth());
        m.put("division", s.getDivision());
        m.put("approvalDate", s.getApprovalDate() != null ? s.getApprovalDate().format(TS) : null);
        m.put("createdDate", s.getCreatedDate() != null ? s.getCreatedDate().format(TS) : null);
        m.put("approvedBy", s.getApprovedBy());
        m.put("totalRecords", s.getTotalRecords());
        m.put("uniqueCustomers", snapshotAccounts(s).size());
        m.put("status", s.getStatus());
        m.put("sessionId", s.getSessionId());
        return m;
    }

    public Map<String, Object> computeSummaryStats(List<Map<String, Object>> rows) {
        return computeSummary(rows);
    }

    private Map<String, Object> computeSummary(List<Map<String, Object>> rows) {
        if (rows == null || rows.isEmpty()) return new LinkedHashMap<>();
        return multiFileImportService.computeStep6SummaryStats(rows);
    }

    private List<Map<String, Object>> parseJsonArray(String json) {
        if (json == null || json.trim().isEmpty()) return new ArrayList<>();
        try {
            String trimmed = json.trim();
            if (trimmed.startsWith("\"") && trimmed.endsWith("\"") && trimmed.length() > 2) {
                try {
                    Object unwrapped = mapper.readValue(trimmed, Object.class);
                    if (unwrapped instanceof String) {
                        trimmed = (String) unwrapped;
                    }
                } catch (Exception ignored) {}
            }
            return mapper.readValue(trimmed, new TypeReference<List<Map<String, Object>>>() {});
        } catch (Exception e) {
            System.err.println("MonthlyDirectoryService: failed to parse JSON array: " + e.getMessage());
            return new ArrayList<>();
        }
    }

    private Map<String, Object> parseJsonObject(String json) {
        if (json == null || json.trim().isEmpty()) return new LinkedHashMap<>();
        try {
            String trimmed = json.trim();
            if (trimmed.startsWith("\"") && trimmed.endsWith("\"") && trimmed.length() > 2) {
                try {
                    Object unwrapped = mapper.readValue(trimmed, Object.class);
                    if (unwrapped instanceof String) {
                        trimmed = (String) unwrapped;
                    }
                } catch (Exception ignored) {}
            }
            return mapper.readValue(trimmed, new TypeReference<Map<String, Object>>() {});
        } catch (Exception e) {
            System.err.println("MonthlyDirectoryService: failed to parse JSON object: " + e.getMessage());
            return new LinkedHashMap<>();
        }
    }

    private String cellString(Object val) {
        if (val == null) return "";
        if (val instanceof Map) {
            Object inner = ((Map<?, ?>) val).get("value");
            return inner != null ? String.valueOf(inner) : "";
        }
        return String.valueOf(val);
    }

    private String strVal(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    /** Prepends one entry (newest first) to the snapshot's persisted audit history. */
    private void appendAudit(MonthlyDirectorySnapshot s, String user, String action, Map<String, Object> record,
                             int recordIndex, Map<String, Object> changes, String statusBefore, String statusAfter) throws Exception {
        List<Map<String, Object>> log = parseJsonArray(s.getAuditLogJson());
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("timestamp", java.time.LocalDateTime.now().format(TS));
        entry.put("user", user);
        entry.put("action", action);
        entry.put("recordIndex", recordIndex);
        entry.put("accountNo", record.get("accountNo"));
        entry.put("statusBefore", statusBefore);
        entry.put("statusAfter", statusAfter);
        entry.put("changes", changes);
        log.add(0, entry);
        s.setAuditLogJson(mapper.writeValueAsString(log));
    }
}
