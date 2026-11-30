package com.ceb.billing.services;

import com.ceb.billing.entities.BillingRecord;
import com.ceb.billing.models.ExcelValidationError;
import com.ceb.billing.repositories.BillingRecordRepository;
import com.ceb.billing.repositories.CostCodeRepository;
import com.ceb.billing.repositories.NetTypeRepository;
import com.ceb.billing.repositories.ExpenseCodeRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.*;

@Service
public class ExcelValidationService {

    @Autowired
    private BillingRecordRepository billingRecordRepository;

    @Autowired
    private CostCodeRepository costCodeRepository;

    @Autowired
    private NetTypeRepository netTypeRepository;

    @Autowired
    private ExpenseCodeRepository expenseCodeRepository;

    private static final Set<String> VALID_BANK_CODES = new HashSet<>(Arrays.asList(
        "BOC", "HNB", "SAMP", "COM", "COMB", "SEYB", "NTB", "PEOP", "DFCC", "NDB", "NSB", "HSBC", "PABC", "SCB",
        "CGL", "CARG", "SMIB", "RDB", "MCB", "UNI", "AIB", "UNION"
    ));

    private static final java.util.Map<String, String> SOLAR_TYPE_CACHE = new java.util.concurrent.ConcurrentHashMap<>();
    private static final java.util.regex.Pattern NON_ALPHANUM_PATTERN = java.util.regex.Pattern.compile("[^a-z0-9]");

    public static String normalizeSolarType(String solarType) {
        if (solarType == null) {
            return null;
        }
        return SOLAR_TYPE_CACHE.computeIfAbsent(solarType, raw -> {
            String s = NON_ALPHANUM_PATTERN.matcher(raw.trim().toLowerCase()).replaceAll("");
            if (s.equals("accounting") || s.equals("netaccounting")) {
                return "Net Accounting";
            }
            if (s.equals("metering") || s.equals("netmetering")) {
                return "Net Metering";
            }
            if (s.equals("plus") || s.equals("netplus")) {
                return "Net Plus";
            }
            if (s.equals("plusplus") || s.equals("netplusplus")) {
                return "Net Plus Plus";
            }
            return raw.trim();
        });
    }

    public static String normalizeTariffType(String tariffType) {
        if (tariffType == null || tariffType.trim().isEmpty()) {
            return "";
        }
        String tt = tariffType.trim().toUpperCase();
        if (tt.contains("FIX")) {
            return "Fix";
        }
        if (tt.contains("VAR")) {
            return "Variable";
        }
        if (tt.equals("L5001") || tt.equals("L5002") || tt.equals("L5005")) {
            return "Fix";
        }
        if (tt.equals("L5006")) {
            return "Variable";
        }
        return tariffType.trim();
    }

    public static String deriveLCode(String solarType, String tariffType) {
        if (solarType == null || tariffType == null) {
            return "";
        }
        String st = normalizeSolarType(solarType);
        String tt = tariffType.trim().toUpperCase();

        boolean isFixed = tt.contains("FIX") || tt.contains("FIXED") || tt.equals("L5001") || tt.equals("L5002") || tt.equals("L5005");
        boolean isVariable = tt.contains("VAR") || tt.contains("VARIABLE") || tt.equals("L5006");

        if (isFixed) {
            if ("Net Accounting".equalsIgnoreCase(st)) {
                return "L5001";
            } else if ("Net Plus".equalsIgnoreCase(st)) {
                return "L5002";
            } else if ("Net Plus Plus".equalsIgnoreCase(st)) {
                return "L5005";
            }
        } else if (isVariable) {
            return "L5006";
        }
        return "";
    }

    /**
     * Validates a single parsed row from the Excel sheet.
     */
    public RowValidationResult validateRow(
            String sheetName,
            int rowNum,
            String rowType,
            String accountNo,
            String customerName,
            String rawFromDate,
            LocalDate fromDate,
            String rawToDate,
            LocalDate toDate,
            String rawImports,
            Double importUnits,
            String rawExports,
            Double exportUnits,
            String rawUnitCost,
            Double unitCost,
            String bankCode,
            String customerAddress,
            String mobileNo,
            String bankAccountNo,
            String branchCode,
            String billingMode,
            String agreementDate,
            Double panelCapacity,
            String solarType,
            String tariffType,
            Set<String> processedRecordsInUpload
    ) {
        RowValidationResult result = new RowValidationResult();
        boolean hasKeyFieldsErrors = false;

        // 1. Mandatory Columns presence/missing value checks
        if (accountNo == null || accountNo.isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Account No", "Account number is missing or empty", false));
            hasKeyFieldsErrors = true;
        } else {
            String cleanAcc = accountNo.trim();
            if (!cleanAcc.matches("\\d+")) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Account No", "Invalid Account Number: Only numeric values are allowed.", false));
                hasKeyFieldsErrors = true;
            } else if (cleanAcc.length() != 10) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Account No", "Account number must be a valid 10-digit numeric string: '" + accountNo + "'", false));
                hasKeyFieldsErrors = true;
            }
        }

        if (customerName == null || customerName.isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Customer Name", "Customer name is missing or empty", false));
        }

        // Only run billing-specific validation if sheet structure is BILLING
        if ("BILLING".equals(rowType)) {
            // From Date check
            if (rawFromDate == null || rawFromDate.isEmpty()) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "From Date", "From Date is missing or empty", false));
                hasKeyFieldsErrors = true;
            } else if (fromDate == null) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "From Date", "Invalid date format for From Date: '" + rawFromDate + "'. Expected format: YYYY-MM-DD", false));
                hasKeyFieldsErrors = true;
            }

            // To Date check
            if (rawToDate == null || rawToDate.isEmpty()) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "To Date", "To Date is missing or empty", false));
            } else if (toDate == null) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "To Date", "Invalid date format for To Date: '" + rawToDate + "'. Expected format: YYYY-MM-DD", false));
            }

            // Imports check
            if (rawImports == null || rawImports.isEmpty()) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Imports", "Imports units is missing or empty", false));
            } else if (importUnits == null) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Imports", "Imports units must be a valid numeric value: '" + rawImports + "'", false));
            } else if (importUnits < 0) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Imports", "Imports units cannot be negative: " + importUnits, false));
            }

            // Exports check
            if (rawExports == null || rawExports.isEmpty()) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Exports", "Exports units is missing or empty", false));
            } else if (exportUnits == null) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Exports", "Exports units must be a valid numeric value: '" + rawImports + "'", false));
            } else if (exportUnits < 0) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Exports", "Exports units cannot be negative: " + exportUnits, false));
            }

            // Unit Cost check
            if (rawUnitCost == null || rawUnitCost.isEmpty()) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Unit Cost", "Unit Cost is missing or empty", false));
            } else if (unitCost == null) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Unit Cost", "Unit Cost must be a valid numeric value: '" + rawUnitCost + "'", false));
            } else if (unitCost < 0) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Unit Cost", "Unit Cost cannot be negative: " + unitCost, false));
            }
        }

        // Missing optional fields warnings check -> treated as non-critical errors
        if (customerAddress == null || customerAddress.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Address", "Address is missing", false));
        }
        if (mobileNo == null || mobileNo.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Mobile No", "Mobile No is missing", false));
        }
        if (bankCode == null || bankCode.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Bank Code", "Bank Code is missing", false));
        }
        if (branchCode == null || branchCode.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Branch Code", "Branch Code is missing", false));
        }
        if (bankAccountNo == null || bankAccountNo.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Bank Account No", "Bank Account No is missing", false));
        }
        if (agreementDate == null || agreementDate.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Agreement Date", "Agreement Date is missing", false));
        }
        if (panelCapacity == null) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Panel Capacity", "Panel Capacity is missing", false));
        }
        if (solarType == null || solarType.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Solar Type", "Solar Type is missing", false));
        } else {
            String normalized = normalizeSolarType(solarType);
            boolean ntExists = netTypeRepository.findByName(normalized).isPresent();
            if (!ntExists) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Solar Type", "Unrecognized net type/solar type: '" + solarType + "'", false));
            }
        }

        String expectedLCode = deriveLCode(solarType, tariffType);
        if (expectedLCode == null || expectedLCode.isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Exp. Code", "L-Code cannot be generated for the given Type and Fix/Variable combination", false));
        } else {
            boolean ecExists = expenseCodeRepository.findByExpCode(expectedLCode).isPresent();
            if (!ecExists) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Exp. Code", "L-Code '" + expectedLCode + "' does not exist in the database", false));
            }
        }

        // If key duplicate check fields are missing/invalid, stop and do not run duplicate checks
        if (hasKeyFieldsErrors || !"BILLING".equals(rowType) || fromDate == null) {
            if (bankCode != null && !bankCode.trim().isEmpty()) {
                String cleanBank = bankCode.trim().toUpperCase();
                if (!VALID_BANK_CODES.contains(cleanBank) && !cleanBank.matches("\\d{4}")) {
                    result.addWarning(new ExcelValidationError(sheetName, rowNum, "Bank Code",
                        "Unrecognized bank code: '" + bankCode + "'. Verified codes are standard Sri Lankan bank acronyms (e.g., BOC, HNB, SAMP, COM) or 4-digit numeric codes.", true));
                }
            }
            return result;
        }

        // 2. Duplicate Checks (Account + Billing Month/Year)
        int year = fromDate.getYear();
        int month = fromDate.getMonthValue();
        String billingMonthStr = fromDate.getMonth().name() + " " + year;
        String dupKey = accountNo + "|" + year + "|" + month;

        // Check in current Excel upload session
        if (processedRecordsInUpload.contains(dupKey)) {
            result.addDuplicate(new ExcelValidationError(sheetName, rowNum, "Duplicate",
                "Duplicate billing record found for Account: " + accountNo + " in billing month: " + billingMonthStr + " within this Excel sheet", false));
            return result;
        }

        // Check against database
        List<BillingRecord> dbRecords = billingRecordRepository.findByCustomerAccountNoAndFromDateYearAndMonth(accountNo, year, month);
        if (!dbRecords.isEmpty()) {
            result.addDuplicate(new ExcelValidationError(sheetName, rowNum, "Duplicate",
                "Duplicate billing record already exists in database for Account: " + accountNo + " in billing month: " + billingMonthStr, false));
            return result;
        }

        // 3. Bank Code warnings — only flag if a non-empty value was actually supplied and invalid
        if (bankCode != null && !bankCode.trim().isEmpty()) {
            String cleanBank = bankCode.trim().toUpperCase();
            if (!VALID_BANK_CODES.contains(cleanBank) && !cleanBank.matches("\\d{4}")) {
                result.addWarning(new ExcelValidationError(sheetName, rowNum, "Bank Code",
                    "Unrecognized bank code: '" + bankCode + "'. Verified codes are standard Sri Lankan bank acronyms (e.g., BOC, HNB, SAMP, COM) or 4-digit numeric codes.", true));
            }
        }

        return result;
    }

    /**
     * Lightweight validation for customer-profile-only rows.
     * These rows have no billing fields (imports/exports/dates), so we check
     * that accountNo and customerName are present and check optional fields.
     */
    public RowValidationResult validateCustomerRow(
            String sheetName,
            int rowNum,
            String accountNo,
            String customerName,
            String customerAddress,
            String mobileNo,
            String bankCode,
            String branchCode,
            String bankAccountNo,
            String agreementDate,
            Double panelCapacity,
            String solarType,
            String costCode,
            String billingMode,
            String refNo,
            Double unitRate,
            String tariffType
    ) {
        RowValidationResult result = new RowValidationResult();
        if (accountNo == null || accountNo.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Account No",
                    "Account number is missing or empty", false));
        } else {
            String cleanAcc = accountNo.trim();
            if (!cleanAcc.matches("\\d+")) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Account No",
                        "Invalid Account Number: Only numeric values are allowed.", false));
            } else if (cleanAcc.length() != 10) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Account No",
                        "Account number must be a valid 10-digit numeric string: '" + accountNo + "'", false));
            }
        }
        if (customerName == null || customerName.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Customer Name",
                    "Customer name is missing or empty", false));
        }

        if (customerAddress == null || customerAddress.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Address", "Address is missing", false));
        }
        if (mobileNo == null || mobileNo.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Mobile No", "Mobile No is missing", false));
        }
        if (bankCode == null || bankCode.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Bank Code", "Bank Code is missing", false));
        } else {
            String cleanBank = bankCode.trim().toUpperCase();
            if (!VALID_BANK_CODES.contains(cleanBank) && !cleanBank.matches("\\d{4}")) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Bank Code",
                    "Unrecognized bank code: '" + bankCode + "'. Verified codes are standard Sri Lankan bank acronyms (e.g., BOC, HNB, SAMP, COM) or 4-digit numeric codes.", false));
            }
        }
        if (branchCode == null || branchCode.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Branch Code", "Branch Code is missing", false));
        }
        if (bankAccountNo == null || bankAccountNo.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Bank Account No", "Bank Account No is missing", false));
        }
        if (agreementDate == null || agreementDate.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Agreement Date", "Agreement Date is missing", false));
        }
        if (panelCapacity == null) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Panel Capacity", "Panel Capacity is missing", false));
        }

        // Lookup validation for Cost Code
        if (costCode == null || costCode.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Cost Code", "Cost Code is missing", false));
        } else {
            boolean ccExists = costCodeRepository.findByCostCode(costCode.trim()).isPresent();
            if (!ccExists) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Cost Code", "Unrecognized cost code: '" + costCode + "'", false));
            }
        }

        // Lookup validation for Net Type / Solar Type
        if (solarType == null || solarType.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Solar Type", "Solar Type is missing", false));
        } else {
            String normalized = normalizeSolarType(solarType);
            boolean ntExists = netTypeRepository.findByName(normalized).isPresent();
            if (!ntExists) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Solar Type", "Unrecognized net type/solar type: '" + solarType + "'", false));
            }
        }

        // Auto-generate L-Code/Expense Code matching solarType and tariffType combination
        String expectedLCode = deriveLCode(solarType, tariffType);
        if (expectedLCode == null || expectedLCode.isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Exp. Code", "L-Code cannot be generated for the given Type and Fix/Variable combination", false));
        } else {
            boolean ecExists = expenseCodeRepository.findByExpCode(expectedLCode).isPresent();
            if (!ecExists) {
                result.addError(new ExcelValidationError(sheetName, rowNum, "Exp. Code", "L-Code '" + expectedLCode + "' does not exist in the database", false));
            }
        }

        // New Master Data column validations
        if (refNo == null || refNo.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Ref. No.", "Ref. No. is missing", false));
        }
        if (unitRate == null) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Unit Rate", "Unit Rate is missing", false));
        } else if (unitRate < 0) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Unit Rate", "Unit Rate cannot be negative", false));
        }
        if (tariffType == null || tariffType.trim().isEmpty()) {
            result.addError(new ExcelValidationError(sheetName, rowNum, "Fix/Variable", "Fix/Variable (Tariff Type) is missing", false));
        }

        return result;
    }

    public void revalidateCustomer(com.ceb.billing.entities.Customer customer) {
        List<String> errors = new java.util.ArrayList<>();
        
        if (customer.getCustomerName() == null || customer.getCustomerName().trim().isEmpty()) {
            errors.add("Customer Name is missing");
        }
        if (customer.getCustomerAddress() == null || customer.getCustomerAddress().trim().isEmpty()) {
            errors.add("Address is missing");
        }
        if (customer.getMobileNo() == null || customer.getMobileNo().trim().isEmpty()) {
            errors.add("Mobile No is missing");
        }
        if (customer.getBankCode() == null || customer.getBankCode().trim().isEmpty()) {
            errors.add("Bank Code is missing");
        } else {
            String cleanBank = customer.getBankCode().trim().toUpperCase();
            if (!VALID_BANK_CODES.contains(cleanBank) && !cleanBank.matches("\\d{4}")) {
                errors.add("Unrecognized bank code: '" + customer.getBankCode() + "'");
            }
        }
        if (customer.getBranchCode() == null || customer.getBranchCode().trim().isEmpty()) {
            errors.add("Branch Code is missing");
        }
        if (customer.getBankAccountNo() == null || customer.getBankAccountNo().trim().isEmpty()) {
            errors.add("Bank Account No is missing");
        }
        if (customer.getSolarType() == null || customer.getSolarType().trim().isEmpty()) {
            errors.add("Solar Type is missing");
        } else {
            String normalized = normalizeSolarType(customer.getSolarType());
            boolean ntExists = netTypeRepository.findByName(normalized).isPresent();
            if (!ntExists) {
                errors.add("Unrecognized net type/solar type: '" + customer.getSolarType() + "'");
            }
        }
        
        // Cost Code
        if (customer.getCostCode() == null) {
            errors.add("Cost Code is missing or unrecognized");
        }
        // Expense Code (L-Code)
        String expectedLCode = deriveLCode(customer.getSolarType(), customer.getTariffType());
        if (expectedLCode == null || expectedLCode.isEmpty()) {
            errors.add("L-Code cannot be generated for the given Type and Fix/Variable combination");
        } else if (customer.getExpenseCode() == null || !expectedLCode.equalsIgnoreCase(customer.getExpenseCode().getExpCode())) {
            errors.add("L-Code does not match the Type and Fix/Variable combination. Expected: " + expectedLCode);
        }

        // Parse directoryJson and check if the current edited values now resolve the mismatches
        String dirJson = customer.getDirectoryJson();
        if (dirJson != null && !dirJson.trim().isEmpty()) {
            try {
                com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper();
                Map<String, Object> dirMap = mapper.readValue(dirJson, new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() {});
                boolean changed = false;

                // 1. Check Name Mismatch
                // The snapshot may store the reference name under "npayName" (NPAY upload path)
                // or under "masterName" (master data path). Try both.
                String npayName = dirMap.get("npayName") != null
                        ? (String) dirMap.get("npayName")
                        : (dirMap.get("masterName") != null ? (String) dirMap.get("masterName") : null);
                String customerName = customer.getCustomerName();
                if ("MISMATCH".equals(dirMap.get("nameMatch")) && customerName != null && npayName != null) {
                    if (MultiFileImportService.namesMatch(customerName, npayName)) {
                        dirMap.put("nameMatch", "MATCH");
                        changed = true;
                    }
                }

                // 2. Check Unit Rate Mismatch
                Double customerUnitRate = customer.getUnitRate();
                Object ngenUnitRateObj = dirMap.get("ngenUnitRate");
                Double ngenUnitRate = ngenUnitRateObj instanceof Number ? ((Number) ngenUnitRateObj).doubleValue() : null;
                if ("MISMATCH".equals(dirMap.get("unitRateMatch")) && customerUnitRate != null && ngenUnitRate != null) {
                    if (Math.abs(customerUnitRate - ngenUnitRate) < 1e-6) {
                        dirMap.put("unitRateMatch", "MATCH");
                        changed = true;
                    }
                }

                // 3. Check Net Type Mismatch
                // The snapshot may use "mainNetType" (set during Step 6 merge) or
                // "masterNetType" / "masterSolarType" (set on the master data path).
                String customerSolar = customer.getSolarType();
                String mainNetType = dirMap.get("mainNetType") != null
                        ? (String) dirMap.get("mainNetType")
                        : (dirMap.get("masterNetType") != null
                                ? (String) dirMap.get("masterNetType")
                                : (dirMap.get("masterSolarType") != null ? (String) dirMap.get("masterSolarType") : null));
                if ("MISMATCH".equals(dirMap.get("netTypeMatch")) && customerSolar != null && mainNetType != null) {
                    String normCustomer = normalizeSolarType(customerSolar);
                    String normMain = normalizeSolarType(mainNetType);
                    if (normCustomer != null && normMain != null && normCustomer.equals(normMain)) {
                        dirMap.put("netTypeMatch", "MATCH");
                        changed = true;
                    }
                }

                if (changed) {
                    List<?> errs = dirMap.get("errors") instanceof List ? (List<?>) dirMap.get("errors") : Collections.emptyList();
                    List<?> warns = dirMap.get("warnings") instanceof List ? (List<?>) dirMap.get("warnings") : Collections.emptyList();
                    boolean isMultiPayment = Boolean.TRUE.equals(dirMap.get("isMultiplePayment")) || "MULTIPLE_PAYMENT".equalsIgnoreCase((String) dirMap.get("status"));
                    boolean isDup = !isMultiPayment && (Boolean.TRUE.equals(dirMap.get("isDuplicateEntry")) || "DUPLICATE".equalsIgnoreCase((String) dirMap.get("status")) || Boolean.TRUE.equals(dirMap.get("hasDuplicateSources")));
                    
                    boolean isNameMismatch = "MISMATCH".equals(dirMap.get("nameMatch"));
                    boolean isUnitRateMismatch = "MISMATCH".equals(dirMap.get("unitRateMatch"));
                    boolean isNetTypeMismatch = "MISMATCH".equals(dirMap.get("netTypeMatch"));

                    String primaryStatus;
                    if (isDup) {
                        primaryStatus = "DUPLICATE";
                    } else if (!errs.isEmpty()) {
                        primaryStatus = "ERROR";
                    } else if (!warns.isEmpty() || isNameMismatch || isUnitRateMismatch || isNetTypeMismatch) {
                        primaryStatus = "WARNING";
                    } else if (isMultiPayment) {
                        primaryStatus = "MULTIPLE_PAYMENT";
                    } else {
                        primaryStatus = "VALID";
                    }
                    dirMap.put("status", primaryStatus);

                    customer.setDirectoryJson(mapper.writeValueAsString(dirMap));
                }
            } catch (Exception e) {
                // Ignore parsing exceptions
            }
        }

        if (errors.isEmpty()) {
            customer.setValidationStatus("VALID");
            customer.setValidationErrors(null);
        } else {
            customer.setValidationStatus("ERROR");
            try {
                customer.setValidationErrors(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(errors));
            } catch (Exception e) {
                customer.setValidationErrors(String.join(", ", errors));
            }
        }
    }

    public void revalidateCustomer(com.ceb.billing.entities.Customer customer, Set<String> validNetTypeNames) {
        List<String> errors = new java.util.ArrayList<>();
        
        if (customer.getCustomerName() == null || customer.getCustomerName().trim().isEmpty()) {
            errors.add("Customer Name is missing");
        }
        if (customer.getCustomerAddress() == null || customer.getCustomerAddress().trim().isEmpty()) {
            errors.add("Address is missing");
        }
        if (customer.getMobileNo() == null || customer.getMobileNo().trim().isEmpty()) {
            errors.add("Mobile No is missing");
        }
        if (customer.getBankCode() == null || customer.getBankCode().trim().isEmpty()) {
            errors.add("Bank Code is missing");
        } else {
            String cleanBank = customer.getBankCode().trim().toUpperCase();
            if (!VALID_BANK_CODES.contains(cleanBank) && !cleanBank.matches("\\d{4}")) {
                errors.add("Unrecognized bank code: '" + customer.getBankCode() + "'");
            }
        }
        if (customer.getBranchCode() == null || customer.getBranchCode().trim().isEmpty()) {
            errors.add("Branch Code is missing");
        }
        if (customer.getBankAccountNo() == null || customer.getBankAccountNo().trim().isEmpty()) {
            errors.add("Bank Account No is missing");
        }
        if (customer.getSolarType() == null || customer.getSolarType().trim().isEmpty()) {
            errors.add("Solar Type is missing");
        } else {
            String normalized = normalizeSolarType(customer.getSolarType());
            boolean ntExists = validNetTypeNames != null 
                    ? (validNetTypeNames.contains(normalized) || (normalized != null && validNetTypeNames.contains(normalized.toUpperCase())))
                    : (normalized != null && netTypeRepository.findByName(normalized).isPresent());
            if (!ntExists) {
                errors.add("Unrecognized net type/solar type: '" + customer.getSolarType() + "'");
            }
        }
        
        // Cost Code
        if (customer.getCostCode() == null) {
            errors.add("Cost Code is missing or unrecognized");
        }
        // Expense Code (L-Code)
        String expectedLCode = deriveLCode(customer.getSolarType(), customer.getTariffType());
        if (expectedLCode == null || expectedLCode.isEmpty()) {
            errors.add("L-Code cannot be generated for the given Type and Fix/Variable combination");
        } else if (customer.getExpenseCode() == null || !expectedLCode.equalsIgnoreCase(customer.getExpenseCode().getExpCode())) {
            errors.add("L-Code does not match the Type and Fix/Variable combination. Expected: " + expectedLCode);
        }

        // Parse directoryJson and check if the current edited values now resolve the mismatches
        String dirJson = customer.getDirectoryJson();
        if (dirJson != null && !dirJson.trim().isEmpty()) {
            try {
                com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper();
                Map<String, Object> dirMap = mapper.readValue(dirJson, new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() {});
                boolean changed = false;

                // 1. Check Name Mismatch
                // The snapshot may store the reference name under "npayName" (NPAY upload path)
                // or under "masterName" (master data path). Try both.
                String npayName = dirMap.get("npayName") != null
                        ? (String) dirMap.get("npayName")
                        : (dirMap.get("masterName") != null ? (String) dirMap.get("masterName") : null);
                String customerName = customer.getCustomerName();
                if ("MISMATCH".equals(dirMap.get("nameMatch")) && customerName != null && npayName != null) {
                    if (MultiFileImportService.namesMatch(customerName, npayName)) {
                        dirMap.put("nameMatch", "MATCH");
                        changed = true;
                    }
                }

                // 2. Check Unit Rate Mismatch
                Double customerUnitRate = customer.getUnitRate();
                Object ngenUnitRateObj = dirMap.get("ngenUnitRate");
                Double ngenUnitRate = ngenUnitRateObj instanceof Number ? ((Number) ngenUnitRateObj).doubleValue() : null;
                if ("MISMATCH".equals(dirMap.get("unitRateMatch")) && customerUnitRate != null && ngenUnitRate != null) {
                    if (Math.abs(customerUnitRate - ngenUnitRate) < 1e-6) {
                        dirMap.put("unitRateMatch", "MATCH");
                        changed = true;
                    }
                }

                // 3. Check Net Type Mismatch
                // The snapshot may use "mainNetType" (set during Step 6 merge) or
                // "masterNetType" / "masterSolarType" (set on the master data path).
                String customerSolar = customer.getSolarType();
                String mainNetType = dirMap.get("mainNetType") != null
                        ? (String) dirMap.get("mainNetType")
                        : (dirMap.get("masterNetType") != null
                                ? (String) dirMap.get("masterNetType")
                                : (dirMap.get("masterSolarType") != null ? (String) dirMap.get("masterSolarType") : null));
                if ("MISMATCH".equals(dirMap.get("netTypeMatch")) && customerSolar != null && mainNetType != null) {
                    String normCustomer = normalizeSolarType(customerSolar);
                    String normMain = normalizeSolarType(mainNetType);
                    if (normCustomer != null && normMain != null && normCustomer.equals(normMain)) {
                        dirMap.put("netTypeMatch", "MATCH");
                        changed = true;
                    }
                }

                if (changed) {
                    List<?> errs = dirMap.get("errors") instanceof List ? (List<?>) dirMap.get("errors") : Collections.emptyList();
                    List<?> warns = dirMap.get("warnings") instanceof List ? (List<?>) dirMap.get("warnings") : Collections.emptyList();
                    boolean isMultiPayment = Boolean.TRUE.equals(dirMap.get("isMultiplePayment")) || "MULTIPLE_PAYMENT".equalsIgnoreCase((String) dirMap.get("status"));
                    boolean isDup = !isMultiPayment && (Boolean.TRUE.equals(dirMap.get("isDuplicateEntry")) || "DUPLICATE".equalsIgnoreCase((String) dirMap.get("status")) || Boolean.TRUE.equals(dirMap.get("hasDuplicateSources")));
                    
                    boolean isNameMismatch = "MISMATCH".equals(dirMap.get("nameMatch"));
                    boolean isUnitRateMismatch = "MISMATCH".equals(dirMap.get("unitRateMatch"));
                    boolean isNetTypeMismatch = "MISMATCH".equals(dirMap.get("netTypeMatch"));

                    String primaryStatus;
                    if (isDup) {
                        primaryStatus = "DUPLICATE";
                    } else if (!errs.isEmpty()) {
                        primaryStatus = "ERROR";
                    } else if (!warns.isEmpty() || isNameMismatch || isUnitRateMismatch || isNetTypeMismatch) {
                        primaryStatus = "WARNING";
                    } else if (isMultiPayment) {
                        primaryStatus = "MULTIPLE_PAYMENT";
                    } else {
                        primaryStatus = "VALID";
                    }
                    dirMap.put("status", primaryStatus);

                    customer.setDirectoryJson(mapper.writeValueAsString(dirMap));
                }
            } catch (Exception e) {
                // Ignore parsing exceptions
            }
        }

        if (errors.isEmpty()) {
            customer.setValidationStatus("VALID");
            customer.setValidationErrors(null);
        } else {
            customer.setValidationStatus("ERROR");
            try {
                customer.setValidationErrors(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(errors));
            } catch (Exception e) {
                customer.setValidationErrors(String.join(", ", errors));
            }
        }
    }

    public static class RowValidationResult {
        private final List<ExcelValidationError> validationMessages = new ArrayList<>();
        private boolean hasErrors = false;
        private boolean hasDuplicate = false;
        private boolean hasWarnings = false;

        public void addError(ExcelValidationError error) {
            validationMessages.add(error);
            hasErrors = true;
        }

        public void addDuplicate(ExcelValidationError duplicate) {
            validationMessages.add(duplicate);
            hasDuplicate = true;
        }

        public void addWarning(ExcelValidationError warning) {
            validationMessages.add(warning);
            hasWarnings = true;
        }

        public List<ExcelValidationError> getValidationMessages() {
            return validationMessages;
        }

        public boolean hasErrors() {
            return hasErrors;
        }

        public boolean hasDuplicate() {
            return hasDuplicate;
        }

        public boolean hasWarnings() {
            return hasWarnings;
        }
    }
}
