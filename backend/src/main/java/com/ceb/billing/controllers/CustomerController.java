package com.ceb.billing.controllers;

import com.ceb.billing.config.UserDetailsImpl;
import com.ceb.billing.entities.ApprovalRequest;
import com.ceb.billing.entities.BillingRecord;
import com.ceb.billing.entities.Customer;
import com.ceb.billing.models.MessageResponse;
import com.ceb.billing.repositories.ApprovalRequestRepository;
import com.ceb.billing.repositories.BillingRecordRepository;
import com.ceb.billing.repositories.CustomerRepository;
import com.ceb.billing.repositories.CostCodeRepository;
import com.ceb.billing.repositories.NetTypeRepository;
import com.ceb.billing.repositories.ExpenseCodeRepository;
import com.ceb.billing.services.ExcelValidationService;
import com.ceb.billing.services.AuditLogService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.lang.NonNull;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Objects;
import java.util.Set;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.time.LocalDate;
import java.time.Month;
import java.time.format.DateTimeFormatter;

@RestController
@RequestMapping
public class CustomerController {

    private static final Logger log = LoggerFactory.getLogger(CustomerController.class);

    @Autowired
    private CustomerRepository customerRepository;

    @Autowired
    private BillingRecordRepository billingRecordRepository;

    @Autowired
    private ApprovalRequestRepository approvalRequestRepository;

    @Autowired
    private AuditLogService auditLogService;

    @Autowired
    private CostCodeRepository costCodeRepository;

    @Autowired
    private NetTypeRepository netTypeRepository;

    @Autowired
    private ExpenseCodeRepository expenseCodeRepository;

    @Autowired
    private com.ceb.billing.services.ExcelValidationService excelValidationService;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private com.ceb.billing.repositories.MonthlyDirectorySnapshotRepository monthlyDirectorySnapshotRepository;

    @Autowired(required = false)
    private com.ceb.billing.services.MonthlyDirectoryHashService monthlyDirectoryHashService;

    @Autowired(required = false)
    private com.ceb.billing.services.PaymentControlService paymentControlService;

    @Autowired
    private com.ceb.billing.services.CustomerHashIndexService customerHashIndexService;

    @Autowired
    private com.ceb.billing.services.AlertService alertService;

    // Fast in-memory cache for pre-mapped monthly snapshot records
    private final Map<String, List<Map<String, Object>>> monthlyRecordsCache = new java.util.concurrent.ConcurrentHashMap<>();

    /** Customer list fields that may be used to sort the Customer Directory (whitelist). */
    private static final java.util.Set<String> SORTABLE_FIELDS = java.util.Set.of(
            "accountNo", "customerName", "agreementDate", "panelCapacity",
            "branchCode", "division", "solarType", "unitRate", "createdAt", "validationStatus");

    /**
     * Converts a Customer JPA entity to a plain Map of scalar values.
     * This avoids Hibernate lazy-load proxy serialization issues that cause
     * HTTP 500 errors when Jackson tries to serialize uninitialised proxies.
     */
    private String str(Map<String, Object> r, String... keys) {
        if (r == null) return null;
        for (String k : keys) {
            Object v = r.get(k);
            if (v instanceof Map) v = ((Map<?, ?>) v).get("value");
            if (v != null) {
                String s = v.toString().trim();
                if (!s.isEmpty() && !"—".equals(s)) return s;
            }
        }
        return null;
    }

    private Double dbl(Map<String, Object> r, String... keys) {
        if (r == null) return null;
        for (String k : keys) {
            Object v = r.get(k);
            if (v instanceof Map) v = ((Map<?, ?>) v).get("value");
            if (v != null) {
                try {
                    String s = v.toString().trim().replace(",", "");
                    if (!s.isEmpty() && !"—".equals(s)) {
                        return Double.parseDouble(s);
                    }
                } catch (Exception ignored) {}
            }
        }
        return null;
    }

    public static String canonicalDivision(String div) {
        return com.ceb.billing.utils.BranchDetector.canonicalDivision(div);
    }

    public static String resolveLocation(Map<String, Object> dto) {
        if (dto == null) return "";

        // 1. Direct snapshotDivision (authoritative upload context, e.g. from MonthlyDirectorySnapshot)
        Object snapDiv = dto.get("snapshotDivision");
        if (snapDiv != null) {
            String canon = canonicalDivision(snapDiv.toString());
            if (!canon.isEmpty()) return canon;
        }

        // 2. Direct division
        Object divObj = dto.get("division");
        if (divObj != null) {
            String canon = canonicalDivision(divObj.toString());
            if (!canon.isEmpty()) return canon;
        }

        // 3. Official CEB Cost Code (464->Kalmunai, 462->Batticaloa, 463->Ampara, 461->Trincomalee, 465->Valaichenai)
        Object ccObj = dto.get("costCode");
        if (ccObj == null) ccObj = dto.get("masterCostCode");
        if (ccObj != null) {
            String canon = com.ceb.billing.utils.BranchDetector.divisionFromCostCode(ccObj.toString());
            if (!canon.isEmpty()) return canon;
        }

        // 4. From directory record if nested
        Object dirObj = dto.get("directory");
        if (dirObj instanceof Map) {
            Map<?, ?> dir = (Map<?, ?>) dirObj;
            Object dSnap = dir.get("snapshotDivision");
            if (dSnap != null) {
                String canon = canonicalDivision(dSnap.toString());
                if (!canon.isEmpty()) return canon;
            }
            Object dDiv = dir.get("division");
            if (dDiv != null) {
                String canon = canonicalDivision(dDiv.toString());
                if (!canon.isEmpty()) return canon;
            }
            Object dCc = dir.get("costCode");
            if (dCc != null) {
                String canon = com.ceb.billing.utils.BranchDetector.divisionFromCostCode(dCc.toString());
                if (!canon.isEmpty()) return canon;
            }
            Object dLoc = dir.get("location");
            if (dLoc != null) {
                String canon = canonicalDivision(dLoc.toString());
                if (!canon.isEmpty()) return canon;
            }
        }

        // 5. From branchCode ONLY if it represents a known CEB division
        Object branchObj = dto.get("branchCode");
        if (branchObj != null) {
            String canon = canonicalDivision(branchObj.toString());
            if (!canon.isEmpty()) return canon;
        }

        // 6. If division is a raw non-empty string that didn't match canonical list, return trimmed
        if (divObj != null && !divObj.toString().trim().isEmpty() && !"null".equalsIgnoreCase(divObj.toString().trim()) && !"—".equals(divObj.toString().trim())) {
            return divObj.toString().trim();
        }

        // 7. Fallback to Account Number prefix ONLY when no authoritative context is provided
        Object accObj = dto.get("accountNo");
        if (accObj != null) {
            String detected = com.ceb.billing.utils.BranchDetector.detectBranch(accObj.toString().trim());
            if (detected != null && !detected.trim().isEmpty()) {
                return detected.trim();
            }
        }

        return "";
    }

    public static boolean matchesLocation(String customerLoc, String targetLoc) {
        if (targetLoc == null || targetLoc.trim().isEmpty() || "ALL".equalsIgnoreCase(targetLoc.trim())) {
            return true;
        }
        if (customerLoc == null || customerLoc.trim().isEmpty()) {
            return false;
        }
        String canonTarget = canonicalDivision(targetLoc);
        String canonCust = canonicalDivision(customerLoc);
        if (!canonTarget.isEmpty() && !canonCust.isEmpty()) {
            return canonTarget.equalsIgnoreCase(canonCust);
        }
        if (!canonTarget.isEmpty()) {
            return customerLoc.trim().toLowerCase().contains(canonTarget.toLowerCase());
        }
        return customerLoc.trim().equalsIgnoreCase(targetLoc.trim());
    }

    private Map<String, Object> mapRecordToDto(Map<String, Object> record) {
        Map<String, Object> dto = new LinkedHashMap<>();
        
        String accountNo = str(record, "accountNo");
        dto.put("accountNo", accountNo != null ? accountNo : "");
        dto.put("customerName", str(record, "customerName", "masterName", "npayName", "ngenName"));
        dto.put("customerAddress", str(record, "customerAddress", "masterAddress", "address"));
        dto.put("mobileNo", str(record, "mobileNo", "masterMobile", "telephone", "phone"));
        
        String agreementDateStr = str(record, "agreementDate", "masterAgreementDate", "masterAgrDate");
        LocalDate agreementDate = null;
        if (agreementDateStr != null && !agreementDateStr.trim().isEmpty() && !"—".equals(agreementDateStr)) {
            try {
                agreementDate = LocalDate.parse(agreementDateStr.trim());
            } catch (Exception e) {
                // Ignore parse errors
            }
        }
        dto.put("agreementDate", agreementDate != null ? agreementDate.toString() : null);
        
        dto.put("panelCapacity", dbl(record, "panelCapacity", "masterPanelCapacity", "masterPanelCap", "capacity"));
        dto.put("bankCode", str(record, "bankCode", "masterBankCode"));
        dto.put("branchCode", str(record, "branchCode", "masterBranchCode"));
        dto.put("bankAccountNo", str(record, "bankAccountNo", "masterBankAccountNo"));
        dto.put("refNo", str(record, "refNo", "masterRefNo"));
        dto.put("tariffType", str(record, "tariffType", "masterTariffType"));
        
        String solarType = str(record, "solarType", "masterNetType", "ngenNetType", "npayNetType");
        dto.put("solarType", solarType);
        dto.put("netTypeName", solarType);
        
        Double unitRate = dbl(record, "unitRate", "masterUnitRate", "ngenUnitRate");
        dto.put("unitRate", unitRate);
        
        String costCode = str(record, "costCode", "masterCostCode", "cost_code");
        dto.put("costCode", costCode);
        if (costCode != null) {
            Long ccId = (customerHashIndexService != null) ? customerHashIndexService.getCostCodeId(costCode) : null;
            if (ccId != null) {
                dto.put("costCodeId", ccId);
            } else if (costCodeRepository != null) {
                costCodeRepository.findByCostCode(costCode.trim()).ifPresent(cc -> dto.put("costCodeId", cc.getId()));
            }
        }
        
        String expenseCode = str(record, "billingMode", "expenseCode", "lCode", "masterBillingMode", "masterExpenseCode", "masterLCode", "expCode");
        if (expenseCode == null && solarType != null && dto.get("tariffType") != null) {
            expenseCode = ExcelValidationService.deriveLCode(solarType, (String) dto.get("tariffType"));
        }
        dto.put("expenseCode", expenseCode);
        if (expenseCode != null) {
            Long ecId = (customerHashIndexService != null) ? customerHashIndexService.getExpenseCodeId(expenseCode) : null;
            if (ecId != null) {
                dto.put("expenseCodeId", ecId);
            } else if (expenseCodeRepository != null) {
                final String cleanEc = expenseCode.trim();
                expenseCodeRepository.findByExpCode(cleanEc).ifPresent(ec -> dto.put("expenseCodeId", ec.getId()));
            }
        }
        
        if (solarType != null) {
            Long ntId = (customerHashIndexService != null) ? customerHashIndexService.getNetTypeId(solarType) : null;
            if (ntId != null) {
                dto.put("netTypeId", ntId);
            } else if (netTypeRepository != null) {
                netTypeRepository.findByName(solarType.trim()).ifPresent(nt -> dto.put("netTypeId", nt.getId()));
            }
        }
        
        String validationStatus = "VALID";
        String status = str(record, "status");
        if ("ERROR".equalsIgnoreCase(status)) {
            validationStatus = "ERROR";
        }
        dto.put("validationStatus", validationStatus);
        
        dto.put("validationErrors", record.get("errors"));
        dto.put("directory", record);
        
        // Resolve division: Priority 1: snapshotDivision, Priority 2: division, Priority 3: costCode, Priority 4: branchCode, Priority 5: Fallback BranchDetector
        String recDiv = "";
        Object snapDiv = record.get("snapshotDivision");
        if (snapDiv != null) {
            recDiv = canonicalDivision(snapDiv.toString());
        }
        if (recDiv.isEmpty()) {
            recDiv = canonicalDivision(str(record, "division", "location"));
        }
        if (recDiv.isEmpty()) {
            String cc = str(record, "costCode", "masterCostCode");
            recDiv = com.ceb.billing.utils.BranchDetector.divisionFromCostCode(cc);
        }
        if (recDiv.isEmpty()) {
            recDiv = canonicalDivision(str(record, "branchCode", "masterBranchCode"));
        }
        if (recDiv.isEmpty()) {
            String rawDiv = str(record, "division", "location");
            if (rawDiv != null && !rawDiv.trim().isEmpty() && !"—".equals(rawDiv.trim()) && !"null".equalsIgnoreCase(rawDiv.trim())) {
                recDiv = rawDiv.trim();
            }
        }
        if (recDiv.isEmpty() && accountNo != null) {
            String detected = com.ceb.billing.utils.BranchDetector.detectBranch(accountNo.trim());
            if (detected != null && !detected.trim().isEmpty()) {
                recDiv = detected.trim();
            }
        }
        dto.put("division", recDiv != null ? recDiv : "");
        
        List<String> missingFields = new ArrayList<>();
        String name = (String) dto.get("customerName");
        if (name == null || name.trim().isEmpty()) missingFields.add("Customer Name");
        String addr = (String) dto.get("customerAddress");
        if (addr == null || addr.trim().isEmpty()) missingFields.add("Customer Address");
        String mob = (String) dto.get("mobileNo");
        if (mob == null || mob.trim().isEmpty()) missingFields.add("Mobile No");
        if (agreementDate == null) missingFields.add("Agreement Date");
        Double cap = (Double) dto.get("panelCapacity");
        if (cap == null || cap <= 0) missingFields.add("Panel Capacity");
        String bcode = (String) dto.get("bankCode");
        if (bcode == null || bcode.trim().isEmpty()) missingFields.add("Bank Code");
        String bacc = (String) dto.get("bankAccountNo");
        if (bacc == null || bacc.trim().isEmpty()) missingFields.add("Bank Account No");
        
        String solar = solarType != null ? solarType.trim() : "";
        if (solar.isEmpty()) missingFields.add("Solar System Type");
        
        String ref = (String) dto.get("refNo");
        if (ref == null || ref.trim().isEmpty()) missingFields.add("Ref No");
        if (unitRate == null) missingFields.add("Unit Rate");

        boolean hasNameMismatch = "MISMATCH".equals(record.get("nameMatch"));
        boolean hasUnitRateMismatch = "MISMATCH".equals(record.get("unitRateMatch"));
        boolean hasNetTypeMismatch = "MISMATCH".equals(record.get("netTypeMatch"));
        
        boolean isMasterFound = true;
        if (record.containsKey("masterDataFound")) {
            isMasterFound = Boolean.TRUE.equals(record.get("masterDataFound"));
        }
        boolean isNewCust = !isMasterFound || Boolean.TRUE.equals(record.get("isNewCustomer"));
        boolean isPaymentHold = Boolean.TRUE.equals(record.get("paymentHold"));
        boolean isNoBill = Boolean.TRUE.equals(record.get("masterOnly")) || Boolean.TRUE.equals(record.get("noBillingData"));
        
        boolean isPaymentMismatch = false;
        Object pMap = record.get("mergedPayment");
        if (pMap instanceof Map) {
            isPaymentMismatch = Boolean.TRUE.equals(((Map<?, ?>) pMap).get("mismatch"));
        }
        
        boolean isRejected = "REJECTED".equals(record.get("status")) || Boolean.TRUE.equals(record.get("rejected"));
        boolean isOutstanding = (isNewCust || isPaymentHold || isNoBill || isPaymentMismatch) && !isRejected;

        if (hasNameMismatch) missingFields.add("Name Mismatch");
        if (hasUnitRateMismatch) missingFields.add("Unit Rate Mismatch");
        if (hasNetTypeMismatch) missingFields.add("Net Type Mismatch");

        boolean isComplete = missingFields.isEmpty() && !hasNameMismatch && !hasUnitRateMismatch && !hasNetTypeMismatch && !isOutstanding && !isRejected;

        dto.put("isComplete", isComplete);
        dto.put("missingFields", missingFields);

        // Populate canonical payment status and financials
        if (paymentControlService != null) {
            try {
                com.ceb.billing.models.PaymentEligibilityResult elig = paymentControlService.canPay(record);
                dto.put("paymentStatus", elig.getPaymentStatus());
                dto.put("isPaymentEligible", elig.isEligible());
                dto.put("paymentHoldReasons", elig.getHoldReasons());
                if (elig.getFinancials() != null) {
                    dto.put("currentPayment", elig.getFinancials().get("currentPayment"));
                    dto.put("totalPayable", elig.getFinancials().get("totalPayable"));
                    dto.put("outstandingBalance", elig.getFinancials().get("outstandingBalance"));
                }
            } catch (Exception ignored) {}
        }
        
        dto.put("directory", record);
        return dto;
    }

    private Map<String, Object> toSafeDto(Customer c) {
        if (c == null) return new LinkedHashMap<>();
        if (customerHashIndexService != null) {
            Map<String, Object> cached = customerHashIndexService.getByAccountNo(c.getAccountNo());
            if (cached != null) return cached;
            return customerHashIndexService.toSafeDto(c);
        }
        Map<String, Object> dto = new LinkedHashMap<>();
        try {
            // Full merged Monthly Directory record so the Customer 360 view can show the same
            // Master / CEB Assist / NGEN / NPAY detail. Returned as a parsed object (or null).
            Object directory = null;
            Map<String, Object> dirMap = null;
            if (c.getDirectoryJson() != null && !c.getDirectoryJson().trim().isEmpty()) {
                try {
                    dirMap = objectMapper.readValue(c.getDirectoryJson(),
                            new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() {});
                    directory = dirMap;
                } catch (Exception e) {
                    directory = null;
                    dirMap = null;
                }
            }

            dto.put("accountNo",       c.getAccountNo());

            String custName = c.getCustomerName();
            if ((custName == null || custName.trim().isEmpty()) && dirMap != null) {
                custName = str(dirMap, "customerName", "masterName", "npayName", "ngenName");
            }
            dto.put("customerName",    custName);

            String custAddr = c.getCustomerAddress();
            if ((custAddr == null || custAddr.trim().isEmpty()) && dirMap != null) {
                custAddr = str(dirMap, "customerAddress", "masterAddress", "address");
            }
            dto.put("customerAddress", custAddr);

            String mob = c.getMobileNo();
            if ((mob == null || mob.trim().isEmpty()) && dirMap != null) {
                mob = str(dirMap, "mobileNo", "masterMobile", "telephone", "phone");
            }
            dto.put("mobileNo",        mob);

            String agrDate = c.getAgreementDate() != null ? c.getAgreementDate().toString() : null;
            if (agrDate == null && dirMap != null) {
                agrDate = str(dirMap, "agreementDate", "masterAgreementDate", "masterAgrDate");
            }
            dto.put("agreementDate",   agrDate);

            Double panCap = c.getPanelCapacity();
            if ((panCap == null || panCap <= 0) && dirMap != null) {
                panCap = dbl(dirMap, "panelCapacity", "masterPanelCapacity", "masterPanelCap", "capacity");
            }
            dto.put("panelCapacity",   panCap);

            String bCode = c.getBankCode();
            if ((bCode == null || bCode.trim().isEmpty()) && dirMap != null) {
                bCode = str(dirMap, "bankCode", "masterBankCode");
            }
            dto.put("bankCode",        bCode);

            String brCode = c.getBranchCode();
            if ((brCode == null || brCode.trim().isEmpty()) && dirMap != null) {
                brCode = str(dirMap, "branchCode", "masterBranchCode");
            }
            dto.put("branchCode",      brCode);

            String bAcc = c.getBankAccountNo();
            if ((bAcc == null || bAcc.trim().isEmpty()) && dirMap != null) {
                bAcc = str(dirMap, "bankAccountNo", "masterBankAccountNo");
            }
            dto.put("bankAccountNo",   bAcc);

            String sType = c.getSolarType();
            if ((sType == null || sType.trim().isEmpty()) && dirMap != null) {
                sType = str(dirMap, "solarType", "masterNetType", "ngenNetType", "npayNetType");
            }
            dto.put("solarType",       sType);

            String ref = c.getRefNo();
            if ((ref == null || ref.trim().isEmpty()) && dirMap != null) {
                ref = str(dirMap, "refNo", "masterRefNo");
            }
            dto.put("refNo",           ref);

            Double uRate = c.getUnitRate();
            if (uRate == null && dirMap != null) {
                uRate = dbl(dirMap, "unitRate", "masterUnitRate", "ngenUnitRate");
            }
            dto.put("unitRate",        uRate);

            String tType = c.getTariffType();
            if ((tType == null || tType.trim().isEmpty()) && dirMap != null) {
                tType = str(dirMap, "tariffType", "masterTariffType");
            }
            dto.put("tariffType",      tType);

            dto.put("createdAt",       c.getCreatedAt() != null ? c.getCreatedAt().toString() : null);

            // Safely read lazy associations or fall back to directory JSON / lookup
            String costCodeVal = null;
            final Long[] costCodeIdHolder = new Long[]{null};
            try {
                if (c.getCostCode() != null) {
                    costCodeVal = c.getCostCode().getCostCode();
                    costCodeIdHolder[0] = c.getCostCode().getId();
                }
            } catch (Exception ignored) {}
            if (costCodeVal == null && dirMap != null) {
                costCodeVal = str(dirMap, "costCode", "masterCostCode", "cost_code");
                if (costCodeVal != null) {
                    final String ccTrim = costCodeVal.trim();
                    costCodeRepository.findByCostCode(ccTrim).ifPresent(cc -> costCodeIdHolder[0] = cc.getId());
                }
            }
            dto.put("costCode", costCodeVal);
            dto.put("costCodeId", costCodeIdHolder[0]);

            String netTypeNameVal = null;
            final Long[] netTypeIdHolder = new Long[]{null};
            try {
                if (c.getNetType() != null) {
                    netTypeNameVal = c.getNetType().getName();
                    netTypeIdHolder[0] = c.getNetType().getId();
                }
            } catch (Exception ignored) {}
            if (netTypeNameVal == null) {
                netTypeNameVal = sType;
            }
            if (netTypeNameVal != null && netTypeIdHolder[0] == null) {
                final String ntTrim = netTypeNameVal.trim();
                netTypeRepository.findByName(ntTrim).ifPresent(nt -> netTypeIdHolder[0] = nt.getId());
            }
            dto.put("netTypeName", netTypeNameVal);
            dto.put("netTypeId", netTypeIdHolder[0]);

            String expenseCodeVal = null;
            final Long[] expenseCodeIdHolder = new Long[]{null};
            try {
                if (c.getExpenseCode() != null) {
                    expenseCodeVal = c.getExpenseCode().getExpCode();
                    expenseCodeIdHolder[0] = c.getExpenseCode().getId();
                }
            } catch (Exception ignored) {}
            if (expenseCodeVal == null && dirMap != null) {
                expenseCodeVal = str(dirMap, "billingMode", "expenseCode", "lCode", "masterBillingMode", "masterExpenseCode", "masterLCode", "expCode");
            }
            if (expenseCodeVal == null && sType != null && tType != null) {
                expenseCodeVal = ExcelValidationService.deriveLCode(sType, tType);
            }
            if (expenseCodeVal != null && expenseCodeIdHolder[0] == null) {
                final String cleanEc = expenseCodeVal.trim();
                expenseCodeRepository.findByExpCode(cleanEc).ifPresentOrElse(ec -> expenseCodeIdHolder[0] = ec.getId(), () -> {
                    try {
                        expenseCodeRepository.findById(Long.parseLong(cleanEc)).ifPresent(ec -> expenseCodeIdHolder[0] = ec.getId());
                    } catch (Exception ignored) {
                        expenseCodeRepository.findAll().stream()
                            .filter(e -> cleanEc.equalsIgnoreCase(e.getExp()) || cleanEc.equalsIgnoreCase(e.getExpCode()))
                            .findFirst()
                            .ifPresent(ec -> expenseCodeIdHolder[0] = ec.getId());
                    }
                });
            }
            dto.put("expenseCode", expenseCodeVal);
            dto.put("expenseCodeId", expenseCodeIdHolder[0]);

            dto.put("validationStatus", c.getValidationStatus());
            dto.put("validationErrors", c.getValidationErrors());

            String div = canonicalDivision(c.getDivision());
            if (div.isEmpty() && c.getCostCode() != null) {
                div = com.ceb.billing.utils.BranchDetector.divisionFromCostCode(c.getCostCode().getCostCode());
            }
            if (div.isEmpty() && dirMap != null) {
                div = canonicalDivision(str(dirMap, "snapshotDivision", "division", "location"));
            }
            if (div.isEmpty()) {
                div = canonicalDivision(c.getBranchCode());
            }
            if (div.isEmpty() && c.getDivision() != null && !c.getDivision().trim().isEmpty() && !"—".equals(c.getDivision().trim())) {
                div = c.getDivision().trim();
            }
            if (div.isEmpty() && c.getAccountNo() != null) {
                div = com.ceb.billing.utils.BranchDetector.detectBranch(c.getAccountNo().trim());
            }
            dto.put("division",        div != null ? div : "");
            dto.put("directory", directory);

            // Compute Completeness (Complete Details vs Missing Details)
            List<String> missingFields = new ArrayList<>();
            if (custName == null || custName.trim().isEmpty()) missingFields.add("Customer Name");
            if (custAddr == null || custAddr.trim().isEmpty()) missingFields.add("Customer Address");
            if (mob == null || mob.trim().isEmpty()) missingFields.add("Mobile No");
            if (c.getAgreementDate() == null && agrDate == null) missingFields.add("Agreement Date");
            if (panCap == null || panCap <= 0) missingFields.add("Panel Capacity");
            if (bCode == null || bCode.trim().isEmpty()) missingFields.add("Bank Code");
            if (bAcc == null || bAcc.trim().isEmpty()) missingFields.add("Bank Account No");
            
            String solar = sType != null ? sType.trim() : "";
            if (solar.isEmpty() && netTypeNameVal != null) {
                solar = netTypeNameVal.trim();
            }
            if (solar.isEmpty()) missingFields.add("Solar System Type");
            
            if (ref == null || ref.trim().isEmpty()) missingFields.add("Ref No");
            if (uRate == null) missingFields.add("Unit Rate");

            boolean hasNameMismatch = false;
            boolean hasUnitRateMismatch = false;
            boolean hasNetTypeMismatch = false;
            boolean isOutstanding = false;

            if (directory instanceof Map) {
                Map<?, ?> dMap = (Map<?, ?>) directory;
                hasNameMismatch = "MISMATCH".equals(dMap.get("nameMatch"));
                hasUnitRateMismatch = "MISMATCH".equals(dMap.get("unitRateMatch"));
                hasNetTypeMismatch = "MISMATCH".equals(dMap.get("netTypeMatch"));
                
                boolean isMasterFound = true;
                if (dMap.containsKey("masterDataFound")) {
                    isMasterFound = Boolean.TRUE.equals(dMap.get("masterDataFound"));
                }
                boolean isNewCust = !isMasterFound || Boolean.TRUE.equals(dMap.get("isNewCustomer"));
                boolean isPaymentHold = Boolean.TRUE.equals(dMap.get("paymentHold"));
                boolean isNoBill = Boolean.TRUE.equals(dMap.get("masterOnly")) || Boolean.TRUE.equals(dMap.get("noBillingData"));
                
                boolean isPaymentMismatch = false;
                Object pMap = dMap.get("mergedPayment");
                if (pMap instanceof Map) {
                    isPaymentMismatch = Boolean.TRUE.equals(((Map<?, ?>) pMap).get("mismatch"));
                }
                
                boolean isRejected = "REJECTED".equals(dMap.get("status")) || Boolean.TRUE.equals(dMap.get("rejected"));
                isOutstanding = (isNewCust || isPaymentHold || isNoBill || isPaymentMismatch) && !isRejected;
            }

            if (hasNameMismatch) missingFields.add("Name Mismatch");
            if (hasUnitRateMismatch) missingFields.add("Unit Rate Mismatch");
            if (hasNetTypeMismatch) missingFields.add("Net Type Mismatch");

            boolean isRejected = false;
            if (directory instanceof Map) {
                Map<?, ?> dMap = (Map<?, ?>) directory;
                isRejected = "REJECTED".equals(dMap.get("status")) || Boolean.TRUE.equals(dMap.get("rejected"));
            }
            boolean isComplete = missingFields.isEmpty() && !hasNameMismatch && !hasUnitRateMismatch && !hasNetTypeMismatch && !isOutstanding && !isRejected;

            dto.put("isComplete", isComplete);
            dto.put("missingFields", missingFields);

            // Populate canonical payment status and financials
            if (paymentControlService != null && directory instanceof Map) {
                try {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> dirRecord = (Map<String, Object>) directory;
                    com.ceb.billing.models.PaymentEligibilityResult elig = paymentControlService.canPay(dirRecord);
                    dto.put("paymentStatus", elig.getPaymentStatus());
                    dto.put("isPaymentEligible", elig.isEligible());
                    dto.put("paymentHoldReasons", elig.getHoldReasons());
                    if (elig.getFinancials() != null) {
                        dto.put("currentPayment", elig.getFinancials().get("currentPayment"));
                        dto.put("totalPayable", elig.getFinancials().get("totalPayable"));
                        dto.put("outstandingBalance", elig.getFinancials().get("outstandingBalance"));
                    }
                } catch (Exception ignored) {}
            }
            if (!dto.containsKey("paymentStatus")) {
                dto.put("paymentStatus", "ON_HOLD");
                dto.put("isPaymentEligible", false);
                dto.put("paymentHoldReasons", List.of("No Billing Data for this Customer"));
                dto.put("currentPayment", 0.0);
                dto.put("totalPayable", 0.0);
                dto.put("outstandingBalance", 0.0);
            }
        } catch (Exception ex) {
            log.warn("toSafeDto error for account " + c.getAccountNo() + ": " + ex.getMessage());
        }
        return dto;
    }

    // --- Officer Customer Endpoints ---

    public static LocalDate computeAgreementExpiry(LocalDate agreementDate) {
        if (agreementDate == null) return null;
        return agreementDate.plusYears(7);
    }

    public static LocalDate[] getBillingMonthRange(String billingMonthStr) {
        if (billingMonthStr == null || billingMonthStr.trim().isEmpty()) {
            return null;
        }
        String clean = billingMonthStr.trim();
        try {
            String[] parts = clean.split("\\s+");
            if (parts.length == 2) {
                String monthPart = parts[0].toUpperCase();
                int year = Integer.parseInt(parts[1]);
                Month month = null;
                for (Month m : Month.values()) {
                    if (m.name().equalsIgnoreCase(monthPart) || m.name().startsWith(monthPart)) {
                        month = m;
                        break;
                    }
                }
                if (month != null) {
                    LocalDate start = LocalDate.of(year, month, 1);
                    LocalDate end = start.withDayOfMonth(start.lengthOfMonth());
                    return new LocalDate[]{start, end};
                }
            }
        } catch (Exception ignored) {}
        try {
            DateTimeFormatter fmt = DateTimeFormatter.ofPattern("yyyy-MM-dd");
            LocalDate start = LocalDate.parse(clean + "-01", fmt);
            LocalDate end = start.withDayOfMonth(start.lengthOfMonth());
            return new LocalDate[]{start, end};
        } catch (Exception ignored) {}
        return null;
    }

    public static boolean isSameMonth(String m1, String m2) {
        if (m1 == null || m2 == null) return false;
        String s1 = m1.trim();
        String s2 = m2.trim();
        if (s1.equalsIgnoreCase(s2)) return true;

        LocalDate[] r1 = getBillingMonthRange(s1);
        LocalDate[] r2 = getBillingMonthRange(s2);
        if (r1 != null && r2 != null) {
            return r1[0].equals(r2[0]);
        }
        return false;
    }

    private List<com.ceb.billing.entities.MonthlyDirectorySnapshot> getSnapshotsForBillingMonth(String billingMonth) {
        if (billingMonth == null || billingMonth.trim().isEmpty() || "ALL".equalsIgnoreCase(billingMonth.trim())) {
            return Collections.emptyList();
        }
        String bmTrim = billingMonth.trim();
        List<com.ceb.billing.entities.MonthlyDirectorySnapshot> snaps =
                new ArrayList<>(monthlyDirectorySnapshotRepository.findByBillingMonthIgnoreCase(bmTrim));

        List<com.ceb.billing.entities.MonthlyDirectorySnapshot> all =
                monthlyDirectorySnapshotRepository.findAllByOrderByCreatedDateDesc();
        for (com.ceb.billing.entities.MonthlyDirectorySnapshot s : all) {
            String sMonth = s.getBillingMonth() != null ? s.getBillingMonth().trim() : "";
            if (!sMonth.isEmpty() && isSameMonth(sMonth, bmTrim)) {
                boolean alreadyPresent = false;
                for (com.ceb.billing.entities.MonthlyDirectorySnapshot existing : snaps) {
                    if (Objects.equals(existing.getId(), s.getId())) {
                        alreadyPresent = true;
                        break;
                    }
                }
                if (!alreadyPresent) {
                    snaps.add(s);
                }
            }
        }

        // Filter out REJECTED snapshots and sort: prefer APPROVED, then newest
        snaps.removeIf(s -> "REJECTED".equalsIgnoreCase(s.getStatus()));

        snaps.sort((a, b) -> {
            boolean aApp = "APPROVED".equalsIgnoreCase(a.getStatus());
            boolean bApp = "APPROVED".equalsIgnoreCase(b.getStatus());
            if (aApp != bApp) return aApp ? -1 : 1; // APPROVED comes first
            java.time.LocalDateTime tA = a.getCreatedDate() != null ? a.getCreatedDate() : java.time.LocalDateTime.MIN;
            java.time.LocalDateTime tB = b.getCreatedDate() != null ? b.getCreatedDate() : java.time.LocalDateTime.MIN;
            int cmp = tB.compareTo(tA);
            if (cmp != 0) return cmp;
            Long idA = a.getId() != null ? a.getId() : 0L;
            Long idB = b.getId() != null ? b.getId() : 0L;
            return idB.compareTo(idA);
        });

        // Retain best snapshot per division slot
        Map<String, com.ceb.billing.entities.MonthlyDirectorySnapshot> byDivision = new LinkedHashMap<>();
        List<com.ceb.billing.entities.MonthlyDirectorySnapshot> unassigned = new ArrayList<>();
        for (com.ceb.billing.entities.MonthlyDirectorySnapshot s : snaps) {
            String div = canonicalDivision(s.getDivision());
            if (!div.isEmpty()) {
                byDivision.putIfAbsent(div.toLowerCase(), s);
            } else {
                unassigned.add(s);
            }
        }

        List<com.ceb.billing.entities.MonthlyDirectorySnapshot> result = new ArrayList<>(byDivision.values());
        result.addAll(unassigned);
        return result;
    }

    private Map<String, Object> convertBillingRecordToMap(BillingRecord br, String billingMonth) {
        Map<String, Object> map = new LinkedHashMap<>();
        Customer c = br.getCustomer();
        String accountNo = c != null ? c.getAccountNo() : "";
        map.put("accountNo", accountNo);
        map.put("customerName", c != null ? c.getCustomerName() : "");
        map.put("customerAddress", c != null ? c.getCustomerAddress() : "");
        map.put("mobileNo", c != null ? c.getMobileNo() : "");
        map.put("bankCode", c != null ? c.getBankCode() : "");
        map.put("branchCode", c != null ? c.getBranchCode() : "");
        map.put("bankAccountNo", c != null ? c.getBankAccountNo() : "");
        map.put("refNo", br.getRefNo() != null ? br.getRefNo() : (c != null ? c.getRefNo() : ""));
        map.put("agreementDate", c != null && c.getAgreementDate() != null ? c.getAgreementDate().toString() : null);
        map.put("panelCapacity", c != null ? c.getPanelCapacity() : null);
        map.put("solarType", c != null ? c.getSolarType() : "");
        map.put("tariffType", c != null ? c.getTariffType() : "");
        map.put("unitRate", br.getUnitCost() != null ? br.getUnitCost() : (c != null ? c.getUnitRate() : null));
        map.put("billingMode", br.getBillingMode() != null ? br.getBillingMode() : "");
        map.put("costCode", c != null && c.getCostCode() != null ? c.getCostCode().getCostCode() : "");

        String div = (c != null) ? canonicalDivision(c.getDivision()) : "";
        if (div.isEmpty() && c != null && c.getCostCode() != null) {
            div = com.ceb.billing.utils.BranchDetector.divisionFromCostCode(c.getCostCode().getCostCode());
        }
        if (div.isEmpty() && accountNo != null) {
            String detectedArea = com.ceb.billing.utils.BranchDetector.detectBranch(accountNo);
            div = (detectedArea != null) ? detectedArea : "";
        }
        map.put("division", div != null ? div : "");
        map.put("snapshotDivision", div != null ? div : "");
        map.put("billingMonth", billingMonth);

        map.put("prevReadingDate", br.getPrevReadingDate() != null ? br.getPrevReadingDate().toString() : (br.getFromDate() != null ? br.getFromDate().toString() : null));
        map.put("currReadingDate", br.getCurrReadingDate() != null ? br.getCurrReadingDate().toString() : (br.getToDate() != null ? br.getToDate().toString() : null));
        map.put("kwhImport", br.getKwhImport() != null ? br.getKwhImport() : br.getImportUnits());
        map.put("kwhExport", br.getKwhExport() != null ? br.getKwhExport() : br.getExportUnits());
        map.put("kwhSales", br.getKwhSales() != null ? br.getKwhSales() : br.getNetUnit());
        map.put("energyPurchase", br.getEnergyPurchase() != null ? br.getEnergyPurchase() : br.getTotalAmount());
        map.put("billSetOff", br.getBillSetOff() != null ? br.getBillSetOff() : 0.0);
        map.put("retentionMoney", br.getRetentionMoney() != null ? br.getRetentionMoney() : 0.0);
        map.put("payment", br.getPayment() != null ? br.getPayment() : 0.0);
        map.put("paymentSettled", br.getPaymentSettled() != null ? br.getPaymentSettled() : 0.0);
        map.put("outstandingBalance", br.getOutstandingBalance() != null ? br.getOutstandingBalance() : 0.0);
        map.put("status", "VALID");
        return map;
    }

    private List<Map<String, Object>> getAllMappedRecords() {
        List<Map<String, Object>> cached = monthlyRecordsCache.get("ALL");
        if (cached != null) {
            return cached;
        }
        List<Map<String, Object>> allMapped = new ArrayList<>();
        Set<String> seenAccounts = new HashSet<>();

        // 1. Gather all distinct non-rejected billing months from snapshots, ordered newest first
        List<com.ceb.billing.entities.MonthlyDirectorySnapshot> allSnapshots =
                monthlyDirectorySnapshotRepository != null ? monthlyDirectorySnapshotRepository.findAllByOrderByCreatedDateDesc() : Collections.emptyList();

        Set<String> monthsOrdered = new LinkedHashSet<>();
        if (allSnapshots != null) {
            for (com.ceb.billing.entities.MonthlyDirectorySnapshot snap : allSnapshots) {
                if (snap != null && snap.getBillingMonth() != null && !snap.getBillingMonth().trim().isEmpty()) {
                    if (!"REJECTED".equalsIgnoreCase(snap.getStatus())) {
                        monthsOrdered.add(snap.getBillingMonth().trim());
                    }
                }
            }
        }

        // Also check billingRecordRepository for any additional months
        if (billingRecordRepository != null) {
            try {
                for (BillingRecord br : billingRecordRepository.findAll()) {
                    if (br != null && br.getFromDate() != null) {
                        String mStr = br.getFromDate().getMonth().name().substring(0, 1)
                                + br.getFromDate().getMonth().name().substring(1).toLowerCase()
                                + " " + br.getFromDate().getYear();
                        monthsOrdered.add(mStr);
                    }
                }
            } catch (Exception ignored) {}
        }

        // Process records from each billing month (newest month first)
        for (String month : monthsOrdered) {
            List<Map<String, Object>> monthRecords = getMappedRecordsForBillingMonth(month);
            for (Map<String, Object> rec : monthRecords) {
                String acc = str(rec, "accountNo");
                if (acc == null || acc.trim().isEmpty()) continue;
                String normAcc = acc.trim().toUpperCase(Locale.ROOT);
                if (seenAccounts.contains(normAcc)) continue;
                seenAccounts.add(normAcc);
                allMapped.add(rec);
            }
        }

        // Also include any customer records from customerRepository that were not in any snapshot
        if (customerRepository != null) {
            try {
                List<Customer> allCustomers = customerRepository.findAll();
                for (Customer c : allCustomers) {
                    if (c == null || c.getAccountNo() == null) continue;
                    String normAcc = c.getAccountNo().trim().toUpperCase(Locale.ROOT);
                    if (seenAccounts.contains(normAcc)) continue;
                    try {
                        Map<String, Object> dto = toSafeDto(c);
                        seenAccounts.add(normAcc);
                        allMapped.add(dto);
                    } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
        }

        // Also include any billing records that were not yet in seenAccounts
        if (billingRecordRepository != null) {
            try {
                for (BillingRecord br : billingRecordRepository.findAll()) {
                    if (br == null || br.getCustomer() == null || br.getCustomer().getAccountNo() == null) continue;
                    String normAcc = br.getCustomer().getAccountNo().trim().toUpperCase(Locale.ROOT);
                    if (seenAccounts.contains(normAcc)) continue;
                    try {
                        Map<String, Object> bMap = convertBillingRecordToMap(br, "ALL");
                        Map<String, Object> dto = mapRecordToDto(bMap);
                        seenAccounts.add(normAcc);
                        allMapped.add(dto);
                    } catch (Exception ignored) {}
                }
            } catch (Exception ignored) {}
        }

        List<Map<String, Object>> result = Collections.unmodifiableList(allMapped);
        monthlyRecordsCache.put("ALL", result);
        return result;
    }

    private List<Map<String, Object>> getMappedRecordsForBillingMonth(String bmTrim) {
        if (bmTrim == null || bmTrim.trim().isEmpty() || "ALL".equalsIgnoreCase(bmTrim)) {
            return getAllMappedRecords();
        }
        String month = bmTrim.trim();
        List<Map<String, Object>> cached = monthlyRecordsCache.get(month);
        if (cached != null) {
            return cached;
        }

        List<com.ceb.billing.entities.MonthlyDirectorySnapshot> snapshots = getSnapshotsForBillingMonth(month);
        List<Map<String, Object>> rawRecords = new ArrayList<>();
        Set<String> seenAccounts = new HashSet<>();
        for (com.ceb.billing.entities.MonthlyDirectorySnapshot snap : snapshots) {
            if (snap.getId() != null && monthlyDirectoryHashService != null && monthlyDirectoryHashService.isCached(snap.getId())) {
                Map<String, Object> snapDto = monthlyDirectoryHashService.getSnapshot(snap.getId());
                if (snapDto != null && snapDto.get("records") instanceof List) {
                    @SuppressWarnings("unchecked")
                    List<Map<String, Object>> list = (List<Map<String, Object>>) snapDto.get("records");
                    for (Map<String, Object> rec : list) {
                        String acc = str(rec, "accountNo");
                        if (acc == null || seenAccounts.contains(acc)) continue;
                        if (snap.getDivision() != null && !snap.getDivision().trim().isEmpty()) {
                            rec.put("snapshotDivision", snap.getDivision().trim());
                        }
                        if (snap.getBillingMonth() != null && !snap.getBillingMonth().trim().isEmpty()) {
                            rec.put("billingMonth", snap.getBillingMonth().trim());
                        }
                        seenAccounts.add(acc);
                        rawRecords.add(new LinkedHashMap<>(rec));
                    }
                    continue;
                }
            }
            if (snap.getFinalDataJson() != null && !snap.getFinalDataJson().trim().isEmpty()) {
                try {
                    List<Map<String, Object>> list = objectMapper.readValue(snap.getFinalDataJson(),
                            new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {});
                    if (list != null) {
                        for (Map<String, Object> rec : list) {
                            String acc = str(rec, "accountNo");
                            if (acc == null || seenAccounts.contains(acc)) continue;
                            if (snap.getDivision() != null && !snap.getDivision().trim().isEmpty()) {
                                rec.put("snapshotDivision", snap.getDivision().trim());
                            }
                            if (snap.getBillingMonth() != null && !snap.getBillingMonth().trim().isEmpty()) {
                                rec.put("billingMonth", snap.getBillingMonth().trim());
                            }
                            seenAccounts.add(acc);
                            rawRecords.add(rec);
                        }
                    }
                } catch (Exception e) {
                    log.warn("Failed to parse finalDataJson from snapshot " + snap.getId() + ": " + e.getMessage());
                }
            }
        }

        // Also synchronize with MySQL billing_records for this billing month
        LocalDate[] monthRange = getBillingMonthRange(month);
        if (monthRange != null) {
            try {
                int yr = monthRange[0].getYear();
                int mo = monthRange[0].getMonthValue();
                List<BillingRecord> bRecords = billingRecordRepository.findAll();
                for (BillingRecord br : bRecords) {
                    if (br.getFromDate() != null && br.getFromDate().getYear() == yr && br.getFromDate().getMonthValue() == mo) {
                        String bAcc = br.getCustomer() != null ? br.getCustomer().getAccountNo() : null;
                        if (bAcc == null) continue;
                        if (!seenAccounts.contains(bAcc)) {
                            Map<String, Object> bMap = convertBillingRecordToMap(br, month);
                            seenAccounts.add(bAcc);
                            rawRecords.add(bMap);
                        }
                    }
                }
            } catch (Exception ex) {
                log.warn("Failed to check billing_records for month " + month + ": " + ex.getMessage());
            }
        }

        // Also include any customer records matching this billing month from customer repository
        List<Customer> allCustomers = customerRepository.findAll();
        for (Customer c : allCustomers) {
            String acc = c.getAccountNo();
            if (acc == null || seenAccounts.contains(acc)) continue;
            if (c.getDirectoryJson() != null && !c.getDirectoryJson().trim().isEmpty()) {
                try {
                    Map<String, Object> dirMap = objectMapper.readValue(c.getDirectoryJson(),
                            new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() {});
                    String cMonth = str(dirMap, "billingMonth");
                    if (cMonth != null && (cMonth.equalsIgnoreCase(month) || isSameMonth(cMonth, month))) {
                        if (c.getDivision() != null && !c.getDivision().trim().isEmpty()) {
                            dirMap.put("snapshotDivision", c.getDivision().trim());
                        }
                        seenAccounts.add(acc);
                        rawRecords.add(dirMap);
                    }
                } catch (Exception ignored) {}
            }
        }

        List<Map<String, Object>> mapped = new ArrayList<>();
        for (Map<String, Object> rec : rawRecords) {
            try {
                mapped.add(mapRecordToDto(rec));
            } catch (Exception ignored) {}
        }
        List<Map<String, Object>> result = Collections.unmodifiableList(mapped);
        monthlyRecordsCache.put(month, result);
        return result;
    }

    @EventListener
    public void invalidateMonthlyRecordsCache(com.ceb.billing.events.CustomerDirectoryChangedEvent event) {
        monthlyRecordsCache.clear();
    }

    private Optional<Map<String, Object>> findSnapshotCustomerRecord(String accountNo) {
        if (monthlyDirectoryHashService != null && monthlyDirectoryHashService.isReady()) {
            Map<String, Object> rec = monthlyDirectoryHashService.findLatestRecordByAccount(accountNo);
            if (rec != null) {
                return Optional.of(new LinkedHashMap<>(rec));
            }
            return Optional.empty();
        }
        for (com.ceb.billing.entities.MonthlyDirectorySnapshot snapshot
                : monthlyDirectorySnapshotRepository.findAllByOrderByCreatedDateDesc()) {
            if (snapshot.getFinalDataJson() == null || snapshot.getFinalDataJson().trim().isEmpty()) {
                continue;
            }
            try {
                List<Map<String, Object>> records = objectMapper.readValue(snapshot.getFinalDataJson(),
                        new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {});
                if (records == null) {
                    continue;
                }
                for (Map<String, Object> record : records) {
                    if (accountNo.equals(str(record, "accountNo"))) {
                        return Optional.of(new LinkedHashMap<>(record));
                    }
                }
            } catch (Exception ex) {
                log.warn("Failed to inspect customer directory snapshot " + snapshot.getId()
                        + " while looking up account " + accountNo + ": " + ex.getMessage());
            }
        }
        return Optional.empty();
    }

    public static String getAgreementStatus(LocalDate agreementDate, LocalDate start, LocalDate end) {
        LocalDate expiry = computeAgreementExpiry(agreementDate);
        if (expiry == null) {
            return "UNKNOWN";
        }
        if (expiry.isBefore(start)) {
            return "EXPIRED";
        }
        if (expiry.isBefore(start.plusMonths(2))) {
            return "EXPIRING_SOON";
        }
        return "ACTIVE";
    }

    @GetMapping("/api/officer/customers/summary")
    @PreAuthorize("hasRole('OFFICER') or hasRole('ADMIN')")
    public ResponseEntity<?> getOfficerCustomersSummary(
            @RequestParam(value = "billingMonth", required = false) String billingMonth,
            @RequestParam(value = "location", required = false) String location) {
        try {
            List<Map<String, Object>> rawRecords = new ArrayList<>();
            final String bmTrim = billingMonth != null ? billingMonth.trim() : "";
            boolean isSpecificMonth = !bmTrim.isEmpty() && !"ALL".equalsIgnoreCase(bmTrim);
            String loc = (location != null) ? location.trim() : "";

            if (isSpecificMonth) {
                rawRecords.addAll(getMappedRecordsForBillingMonth(bmTrim));
            } else {
                rawRecords.addAll(getAllMappedRecords());
            }

            int total = 0;
            int complete = 0;
            int missing = 0;
            int nameMismatch = 0;
            int unitRateMismatch = 0;
            int netTypeMismatch = 0;
            int otherMismatch = 0;
            int outstanding = 0;
            int errors = 0;
            int expired = 0;
            int expiringSoon = 0;
            int rejected = 0;

            LocalDate[] range = null;
            if (isSpecificMonth) {
                range = getBillingMonthRange(bmTrim);
            }

            for (Map<String, Object> rec : rawRecords) {
                Map<String, Object> dto = rec;

                Object dirObj = dto.get("directory");
                Map<?, ?> directory = (dirObj instanceof Map) ? (Map<?, ?>) dirObj : null;
                
                String recBillingMonth = isSpecificMonth ? bmTrim : (directory != null && directory.get("billingMonth") != null ? String.valueOf(directory.get("billingMonth")).trim() : null);

                // Apply location filter strictly by actual location
                if (!loc.isEmpty() && !"ALL".equalsIgnoreCase(loc)) {
                    String custLoc = resolveLocation(dto);
                    if (!matchesLocation(custLoc, loc)) {
                        continue;
                    }
                }

                total++;

                boolean isComplete = Boolean.TRUE.equals(dto.get("isComplete"));
                boolean hasNameMismatch = false;
                boolean hasUnitRateMismatch = false;
                boolean hasNetTypeMismatch = false;
                boolean isOutstanding = false;
                
                if (directory != null) {
                    hasNameMismatch = "MISMATCH".equals(directory.get("nameMatch"));
                    hasUnitRateMismatch = "MISMATCH".equals(directory.get("unitRateMatch"));
                    hasNetTypeMismatch = "MISMATCH".equals(directory.get("netTypeMatch"));
                    
                    boolean isMasterFound = true;
                    if (directory.containsKey("masterDataFound")) {
                        isMasterFound = Boolean.TRUE.equals(directory.get("masterDataFound"));
                    }
                    boolean isNewCust = !isMasterFound || Boolean.TRUE.equals(directory.get("isNewCustomer"));
                    boolean isPaymentHold = Boolean.TRUE.equals(directory.get("paymentHold"));
                    boolean isNoBill = Boolean.TRUE.equals(directory.get("masterOnly")) || Boolean.TRUE.equals(directory.get("noBillingData"));
                    
                    boolean isPaymentMismatch = false;
                    Object pMap = directory.get("mergedPayment");
                    if (pMap instanceof Map) {
                        isPaymentMismatch = Boolean.TRUE.equals(((Map<?, ?>) pMap).get("mismatch"));
                    }
                    
                    isOutstanding = isNewCust || isPaymentHold || isNoBill || isPaymentMismatch;
                } else {
                    boolean isNewCust = Boolean.TRUE.equals(dto.get("isNewCustomer"));
                    boolean isPaymentHold = Boolean.TRUE.equals(dto.get("paymentHold"));
                    boolean isNoBill = Boolean.TRUE.equals(dto.get("masterOnly")) || Boolean.TRUE.equals(dto.get("noBillingData"));
                    isOutstanding = isNewCust || isPaymentHold || isNoBill;
                }

                String valStatus = String.valueOf(dto.get("validationStatus"));
                boolean isRejected = "REJECTED".equalsIgnoreCase(valStatus) 
                        || "REJECTED".equals(dto.get("status")) 
                        || (directory != null && ("REJECTED".equals(directory.get("status")) || Boolean.TRUE.equals(directory.get("rejected"))));
                isOutstanding = isOutstanding && !isRejected;
                if ("ERROR".equalsIgnoreCase(valStatus)) {
                    errors++;
                }

                String agrDateStr = (String) dto.get("agreementDate");
                if (agrDateStr != null && !agrDateStr.trim().isEmpty() && !"—".equals(agrDateStr.trim())) {
                    try {
                        LocalDate agDate = LocalDate.parse(agrDateStr.trim());
                        LocalDate[] targetRange = isSpecificMonth ? range : (recBillingMonth != null ? getBillingMonthRange(recBillingMonth) : null);
                        if (targetRange == null) {
                            LocalDate now = LocalDate.now();
                            targetRange = new LocalDate[]{ now.withDayOfMonth(1), now.withDayOfMonth(now.lengthOfMonth()) };
                        }
                        String statusStr = getAgreementStatus(agDate, targetRange[0], targetRange[1]);
                        if ("EXPIRED".equalsIgnoreCase(statusStr)) {
                            expired++;
                        } else if ("EXPIRING_SOON".equalsIgnoreCase(statusStr)) {
                            expiringSoon++;
                        }
                    } catch (Exception ignored) {}
                }

                boolean hasMismatch = hasNameMismatch || hasUnitRateMismatch || hasNetTypeMismatch;
                boolean isFullyComplete = isComplete && !hasMismatch && !isOutstanding && !isRejected;

                if (isFullyComplete) {
                    complete++;
                } else {
                    missing++;
                    if (hasNameMismatch) nameMismatch++;
                    if (hasUnitRateMismatch) unitRateMismatch++;
                    if (hasNetTypeMismatch) netTypeMismatch++;
                    if (isOutstanding) outstanding++;
                    if (isRejected) rejected++;
                    if (!hasMismatch && !isOutstanding && !isRejected) {
                        otherMismatch++;
                    }
                }
            }

            Map<String, Integer> stats = new LinkedHashMap<>();
            stats.put("total", total);
            stats.put("complete", complete);
            stats.put("missing", missing);
            stats.put("nameMismatch", nameMismatch);
            stats.put("unitRateMismatch", unitRateMismatch);
            stats.put("netTypeMismatch", netTypeMismatch);
            stats.put("otherMismatch", otherMismatch);
            stats.put("outstanding", outstanding);
            stats.put("rejected", rejected);
            stats.put("errors", errors);
            stats.put("expired", expired);
            stats.put("expiringSoon", expiringSoon);

            return ResponseEntity.ok(stats);
        } catch (Exception ex) {
            log.error("GET /api/officer/customers/summary failed: " + ex.getMessage(), ex);
            return ResponseEntity.internalServerError().body(Map.of("message", "Failed to load summary stats: " + ex.getMessage()));
        }
    }

    @GetMapping("/api/officer/customers")
    @PreAuthorize("hasRole('OFFICER') or hasRole('ADMIN')")
    public ResponseEntity<?> getOfficerCustomers(
            @RequestParam(value = "query", required = false) String query,
            @RequestParam(value = "validationStatus", required = false) String validationStatus,
            @RequestParam(value = "location", required = false) String location,
            @RequestParam(value = "completeness", required = false) String completeness,
            @RequestParam(value = "billingMonth", required = false) String billingMonth,
            @RequestParam(value = "agreementStatus", required = false) String agreementStatus,
            @RequestParam(value = "netType", required = false) String netType,
            @RequestParam(value = "sortBy", required = false) String sortBy,
            @RequestParam(value = "direction", required = false) String direction,
            @RequestParam(value = "page", defaultValue = "0") int page,
            @RequestParam(value = "size", defaultValue = "10") int size) {

        try {
            String sortProp = (sortBy != null && SORTABLE_FIELDS.contains(sortBy.trim())) ? sortBy.trim() : "accountNo";
            Sort.Direction dir = "desc".equalsIgnoreCase(direction != null ? direction.trim() : "")
                    ? Sort.Direction.DESC : Sort.Direction.ASC;

            String q = (query != null) ? query.trim() : "";
            String status = (validationStatus != null) ? validationStatus.trim() : "";
            String loc = (location != null) ? location.trim() : "";
            
            List<Map<String, Object>> dtoList = new ArrayList<>();
            int totalCount = 0;
            int totalPages = 0;

            final String bmTrim = billingMonth != null ? billingMonth.trim() : "";
            boolean isSpecificMonth = !bmTrim.isEmpty() && !"ALL".equalsIgnoreCase(bmTrim);

            List<Map<String, Object>> mappedRecords = isSpecificMonth
                    ? getMappedRecordsForBillingMonth(bmTrim)
                    : getAllMappedRecords();

            for (Map<String, Object> dto : mappedRecords) {
                try {
                    // Apply query
                    if (!q.isEmpty()) {
                        String acc = String.valueOf(dto.get("accountNo")).toLowerCase();
                        String name = String.valueOf(dto.get("customerName")).toLowerCase();
                        String mob = String.valueOf(dto.get("mobileNo")).toLowerCase();
                        String queryLower = q.toLowerCase();
                        if (!acc.contains(queryLower) && !name.contains(queryLower) && !mob.contains(queryLower)) {
                            continue;
                        }
                    }

                    // Apply validationStatus
                    if (!status.isEmpty() && !"ALL".equalsIgnoreCase(status)) {
                        String valStatus = String.valueOf(dto.get("validationStatus"));
                        if (!valStatus.equalsIgnoreCase(status)) {
                            continue;
                        }
                    }

                    // Apply location (division) strictly by actual location
                    if (!loc.isEmpty() && !"ALL".equalsIgnoreCase(loc)) {
                        String custLoc = resolveLocation(dto);
                        if (!matchesLocation(custLoc, loc)) {
                            continue;
                        }
                    }

                    // Apply Net Type filter
                    if (netType != null && !netType.trim().isEmpty() && !"ALL".equalsIgnoreCase(netType.trim())) {
                        String recNet = String.valueOf(dto.get("solarType"));
                        if (recNet == null || !recNet.trim().equalsIgnoreCase(netType.trim())) {
                            continue;
                        }
                    }

                    Object dirObj = dto.get("directory");
                    Map<?, ?> directory = (dirObj instanceof Map) ? (Map<?, ?>) dirObj : null;
                    String recBillingMonth = isSpecificMonth ? bmTrim : (directory != null && directory.get("billingMonth") != null ? String.valueOf(directory.get("billingMonth")).trim() : null);

                    // Apply agreementStatus
                    if (agreementStatus != null && !agreementStatus.trim().isEmpty() && !"ALL".equalsIgnoreCase(agreementStatus.trim())) {
                        String agDateStr = (String) dto.get("agreementDate");
                        if (agDateStr == null || agDateStr.trim().isEmpty() || "—".equals(agDateStr.trim())) {
                            continue;
                        }
                        LocalDate agDate = LocalDate.parse(agDateStr.trim());
                        String targetMonth = isSpecificMonth ? bmTrim : recBillingMonth;
                        LocalDate[] range = (targetMonth != null && !targetMonth.isEmpty()) ? getBillingMonthRange(targetMonth) : null;
                        if (range == null) {
                            LocalDate now = LocalDate.now();
                            range = new LocalDate[]{ now.withDayOfMonth(1), now.withDayOfMonth(now.lengthOfMonth()) };
                        }
                        String statusStr = getAgreementStatus(agDate, range[0], range[1]);
                        if (!statusStr.equalsIgnoreCase(agreementStatus.trim())) {
                            continue;
                        }
                    }

                    // Apply completeness
                    if (completeness != null && !completeness.trim().isEmpty() && !"ALL".equalsIgnoreCase(completeness.trim())) {
                        String compFilter = completeness.trim().toUpperCase();
                        boolean isComplete = Boolean.TRUE.equals(dto.get("isComplete"));

                        boolean hasNameMismatch = directory != null && "MISMATCH".equals(directory.get("nameMatch"));
                        boolean hasUnitRateMismatch = directory != null && "MISMATCH".equals(directory.get("unitRateMatch"));
                        boolean hasNetTypeMismatch = directory != null && "MISMATCH".equals(directory.get("netTypeMatch"));

                        boolean isMasterFound = true;
                        if (directory != null && directory.containsKey("masterDataFound")) {
                            isMasterFound = Boolean.TRUE.equals(directory.get("masterDataFound"));
                        }
                        boolean isNewCust = !isMasterFound || (directory != null && Boolean.TRUE.equals(directory.get("isNewCustomer")));
                        boolean isPaymentHold = directory != null && Boolean.TRUE.equals(directory.get("paymentHold"));
                        boolean isNoBill = directory != null && (Boolean.TRUE.equals(directory.get("masterOnly")) || Boolean.TRUE.equals(directory.get("noBillingData")));

                        boolean isPaymentMismatch = false;
                        Object pMap = directory != null ? directory.get("mergedPayment") : null;
                        if (pMap instanceof Map) {
                            isPaymentMismatch = Boolean.TRUE.equals(((Map<?, ?>) pMap).get("mismatch"));
                        }

                        boolean isRejected = directory != null && ("REJECTED".equals(directory.get("status")) || Boolean.TRUE.equals(directory.get("rejected")));
                        boolean isOutstanding = (isNewCust || isPaymentHold || isNoBill || isPaymentMismatch) && !isRejected;

                        boolean hasMismatch = hasNameMismatch || hasUnitRateMismatch || hasNetTypeMismatch;
                        boolean isFullyComplete = isComplete && !hasMismatch && !isOutstanding && !isRejected;

                        if ("COMPLETE".equals(compFilter)) {
                            if (!isFullyComplete) {
                                continue;
                            }
                        } else if ("MISSING".equals(compFilter) || "INCOMPLETE".equals(compFilter)) {
                            if (isFullyComplete) {
                                continue;
                            }
                        } else if ("NAME_MISMATCH".equals(compFilter)) {
                            if (!hasNameMismatch || isOutstanding || isRejected) {
                                continue;
                            }
                        } else if ("UNIT_RATE_MISMATCH".equals(compFilter)) {
                            if (!hasUnitRateMismatch || isOutstanding || isRejected) {
                                continue;
                            }
                        } else if ("NET_TYPE_MISMATCH".equals(compFilter)) {
                            if (!hasNetTypeMismatch || isOutstanding || isRejected) {
                                continue;
                            }
                        } else if ("OTHER_MISMATCHES".equals(compFilter)) {
                            if (isOutstanding || isRejected || hasNameMismatch || hasUnitRateMismatch || hasNetTypeMismatch) {
                                continue;
                            }
                            if (isComplete) {
                                continue;
                            }
                        } else if ("OUTSTANDING".equals(compFilter)) {
                            if (!isOutstanding || isRejected) {
                                continue;
                            }
                        } else if ("REJECTED".equals(compFilter)) {
                            if (!isRejected) {
                                continue;
                            }
                        }
                    }

                    dtoList.add(dto);
                } catch (Exception ex) {
                    log.warn("Skipping parsed customer due to mapping error: " + ex.getMessage());
                }
            }

            // Apply pagination & sorting in memory
            boolean desc = "desc".equalsIgnoreCase(direction != null ? direction.trim() : "");

            dtoList.sort((a, b) -> {
                Object valA = a.get(sortProp);
                Object valB = b.get(sortProp);
                if (valA == null && valB == null) return 0;
                if (valA == null) return desc ? 1 : -1;
                if (valB == null) return desc ? -1 : 1;

                int cmp;
                if (valA instanceof Comparable) {
                    @SuppressWarnings("unchecked")
                    Comparable<Object> compA = (Comparable<Object>) valA;
                    cmp = compA.compareTo(valB);
                } else {
                    cmp = valA.toString().compareTo(valB.toString());
                }
                return desc ? -cmp : cmp;
            });

            totalCount = dtoList.size();
            int fromIndex = Math.min(page * size, totalCount);
            int toIndex = Math.min(fromIndex + size, totalCount);
            dtoList = dtoList.subList(fromIndex, toIndex);
            totalPages = (int) Math.ceil((double) totalCount / size);

            Map<String, Object> response = new LinkedHashMap<>();
            response.put("content",          dtoList);
            response.put("totalElements",    totalCount);
            response.put("totalPages",       totalPages);
            response.put("number",           page);
            response.put("size",             size);
            response.put("numberOfElements", dtoList.size());
            response.put("first",            page == 0);
            response.put("last",             page >= totalPages - 1);
            response.put("empty",            dtoList.isEmpty());

            return ResponseEntity.ok(response);
        } catch (Exception ex) {
            log.error("GET /api/officer/customers failed: " + ex.getMessage(), ex);
            return ResponseEntity.internalServerError().body(Map.of("message", "Failed to load customers: " + ex.getMessage()));
        }
    }

    @GetMapping("/api/officer/customers/{accountNo}")
    @PreAuthorize("hasRole('OFFICER') or hasRole('ADMIN')")
    public ResponseEntity<?> getOfficerCustomerByAccountNo(@PathVariable String accountNo) {
        try {
            if (accountNo == null || accountNo.trim().isEmpty()) {
                return ResponseEntity.notFound().build();
            }
            String cleanAcc = accountNo.trim();
            Optional<Customer> customer = customerRepository.findById(cleanAcc);
            if (customer.isPresent()) {
                return ResponseEntity.ok(toSafeDto(customer.get()));
            }
            // Fallback: check snapshot-mapped customers
            for (Map<String, Object> rec : getAllMappedRecords()) {
                if (cleanAcc.equalsIgnoreCase(str(rec, "accountNo"))) {
                    return ResponseEntity.ok(rec);
                }
            }
            return ResponseEntity.notFound().build();
        } catch (Exception ex) {
            log.error("GET /api/officer/customers/" + accountNo + " failed: " + ex.getMessage(), ex);
            return ResponseEntity.internalServerError().body(Map.of("message", "Failed to load customer: " + ex.getMessage()));
        }
    }

    @GetMapping("/api/officer/customers/{accountNo}/billing")
    @PreAuthorize("hasRole('OFFICER') or hasRole('ADMIN')")
    public ResponseEntity<?> getOfficerCustomerBillingHistory(@PathVariable String accountNo) {
        try {
            if (accountNo == null || accountNo.trim().isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("message", "Account number is required"));
            }
            String cleanAcc = accountNo.trim();
            List<Map<String, Object>> dtoList = getCustomerBillingHistoryRecords(cleanAcc);
            return ResponseEntity.ok(dtoList);
        } catch (Exception ex) {
            log.error("GET /api/officer/customers/" + accountNo + "/billing failed: " + ex.getMessage(), ex);
            return ResponseEntity.internalServerError().body(Map.of("message", "Failed to load billing history: " + ex.getMessage()));
        }
    }

    @PutMapping("/api/officer/customers/{accountNo}")
    @PreAuthorize("hasRole('OFFICER') or hasRole('ADMIN')")
    public ResponseEntity<?> officerUpdateCustomer(@PathVariable String accountNo,
            @RequestBody Map<String, Object> payload) {
        Optional<Customer> optCustomer = customerRepository.findById(Objects.requireNonNull(accountNo));
        Customer customer = optCustomer.orElseGet(() -> {
            Customer c = new Customer();
            c.setAccountNo(accountNo);
            return c;
        });

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        UserDetailsImpl userDetails = (UserDetailsImpl) auth.getPrincipal();

        try {
            ObjectMapper objectMapper = new ObjectMapper();
            objectMapper.registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule());

            Map<String, Object> oldMap = getCustomerFieldMap(customer);

            String oldJson = objectMapper.writeValueAsString(oldMap);
            String newJson = objectMapper.writeValueAsString(payload);

            ApprovalRequest request = new ApprovalRequest(
                    null,
                    accountNo,
                    userDetails.getUsername(),
                    oldJson,
                    newJson,
                    "PENDING");
            request.setDivision(customer.getDivision());
            approvalRequestRepository.save(request);
            auditLogService.log("CUSTOMER_EDIT_REQUEST", "Billing Officer " + userDetails.getUsername()
                    + " submitted customer edit request for " + accountNo);

            flagPendingApprovalInSnapshots(accountNo);

            // Explicitly set status PENDING to notify frontend
            Map<String, Object> response = new HashMap<>();
            response.put("requestId", request.getRequestId());
            response.put("status", "PENDING");
            response.put("message", "Customer edit request queued for administrator approval.");
            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(new MessageResponse("Failed to create approval request: " + e.getMessage()));
        }
    }

    private void flagPendingApprovalInSnapshots(String accountNo) {
        try {
            List<com.ceb.billing.entities.MonthlyDirectorySnapshot> snapshots = monthlyDirectorySnapshotRepository.findAll();
            for (com.ceb.billing.entities.MonthlyDirectorySnapshot snap : snapshots) {
                if (snap.getFinalDataJson() == null || snap.getFinalDataJson().trim().isEmpty()) {
                    continue;
                }
                boolean modified = false;
                List<Map<String, Object>> list = objectMapper.readValue(snap.getFinalDataJson(),
                        new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {});
                if (list != null) {
                    for (Map<String, Object> rec : list) {
                        String acc = str(rec, "accountNo");
                        if (accountNo.equals(acc)) {
                            rec.put("pendingAdminApproval", true);
                            rec.put("approvalStatus", "PENDING_APPROVAL");
                            // Do NOT mark as complete until Admin approves
                            rec.put("isComplete", false);
                            modified = true;
                        }
                    }
                    if (modified) {
                        snap.setFinalDataJson(objectMapper.writeValueAsString(list));
                        monthlyDirectorySnapshotRepository.save(snap);
                    }
                }
            }
        } catch (Exception ex) {
            log.warn("Failed to flag pending approval in snapshots for account " + accountNo + ": " + ex.getMessage());
        }
    }

    private void removeCustomerFromSnapshots(String accountNo) {
        try {
            List<com.ceb.billing.entities.MonthlyDirectorySnapshot> snapshots = monthlyDirectorySnapshotRepository.findAll();
            for (com.ceb.billing.entities.MonthlyDirectorySnapshot snap : snapshots) {
                if (snap.getFinalDataJson() == null || snap.getFinalDataJson().trim().isEmpty()) {
                    continue;
                }
                List<Map<String, Object>> list = objectMapper.readValue(snap.getFinalDataJson(),
                        new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {});
                if (list != null) {
                    int originalSize = list.size();
                    list.removeIf(rec -> accountNo.equals(str(rec, "accountNo")));
                    if (list.size() != originalSize) {
                        snap.setFinalDataJson(objectMapper.writeValueAsString(list));
                        snap.setTotalRecords(list.size());
                        monthlyDirectorySnapshotRepository.save(snap);
                        if (monthlyDirectoryHashService != null) {
                            monthlyDirectoryHashService.evict(snap.getId());
                        }
                    }
                }
            }
        } catch (Exception ex) {
            log.warn("Failed to remove customer from snapshots for account " + accountNo + ": " + ex.getMessage());
        }
    }

    // --- Admin Customer Endpoints ---

    @DeleteMapping("/api/admin/customers/clear-all")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> clearAllCustomers() {
        try {
            long count = customerRepository.count();
            billingRecordRepository.deleteAll();
            customerRepository.deleteAll();
            if (customerHashIndexService != null) {
                customerHashIndexService.clear();
            }
            String adminUsername = SecurityContextHolder.getContext().getAuthentication().getName();
            auditLogService.log("CUSTOMER_DIRECTORY_CLEAR",
                    String.format("Admin %s cleared all %d customer records from Customer Directory", adminUsername, count));
            return ResponseEntity.ok(Map.of("message", "Successfully cleared " + count + " customer records."));
        } catch (Exception ex) {
            log.error("DELETE /api/admin/customers/clear-all failed: " + ex.getMessage(), ex);
            return ResponseEntity.internalServerError().body(Map.of("message", "Failed to clear customers: " + ex.getMessage()));
        }
    }

    @PutMapping("/api/admin/customers/{accountNo}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> adminUpdateCustomer(@PathVariable String accountNo,
            @RequestBody Map<String, Object> payload) {
        try {
            Optional<Customer> optCustomer = customerRepository.findById(Objects.requireNonNull(accountNo));
            Customer customer;
            String oldName = "";
            if (optCustomer.isEmpty()) {
                customer = new Customer();
                customer.setAccountNo(accountNo);
            } else {
                customer = optCustomer.get();
                oldName = customer.getCustomerName() != null ? customer.getCustomerName() : "";
            }
            
            applyCustomerEdits(customer, payload);

            excelValidationService.revalidateCustomer(customer);
            Customer savedCustomer = customerRepository.save(Objects.requireNonNull(customer));
            if (customerHashIndexService != null) {
                customerHashIndexService.putOrUpdate(savedCustomer);
            }

            updateCustomerInSnapshots(accountNo, payload);

            // Audit Log Entry
            String auditDetail = String.format("Admin updated customer account: %s. Name changed from '%s' to '%s'",
                    accountNo, oldName, customer.getCustomerName());
            auditLogService.log("CUSTOMER_UPDATE", auditDetail);

            return ResponseEntity.ok(toSafeDto(savedCustomer));
        } catch (Exception ex) {
            log.error("PUT /api/admin/customers/" + accountNo + " failed: " + ex.getMessage(), ex);
            return ResponseEntity.internalServerError().body(Map.of("message", "Failed to update customer details: " + ex.getMessage()));
        }
    }

    private void updateCustomerInSnapshots(String accountNo, Map<String, Object> payload) {
        try {
            List<com.ceb.billing.entities.MonthlyDirectorySnapshot> snapshots = monthlyDirectorySnapshotRepository.findAll();
            for (com.ceb.billing.entities.MonthlyDirectorySnapshot snap : snapshots) {
                if (snap.getFinalDataJson() == null || snap.getFinalDataJson().trim().isEmpty()) {
                    continue;
                }
                boolean modified = false;
                List<Map<String, Object>> list = objectMapper.readValue(snap.getFinalDataJson(),
                        new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {});
                if (list != null) {
                    for (Map<String, Object> rec : list) {
                        String acc = str(rec, "accountNo");
                        if (accountNo.equals(acc)) {
                            if (payload.containsKey("customerName") && payload.get("customerName") != null) {
                                rec.put("customerName", payload.get("customerName"));
                                rec.put("name", payload.get("customerName"));
                            }
                            if (payload.containsKey("customerAddress") && payload.get("customerAddress") != null) {
                                rec.put("customerAddress", payload.get("customerAddress"));
                                rec.put("address", payload.get("customerAddress"));
                            }
                            if (payload.containsKey("mobileNo") && payload.get("mobileNo") != null) {
                                rec.put("mobileNo", payload.get("mobileNo"));
                            }
                            if (payload.containsKey("agreementDate") && payload.get("agreementDate") != null) {
                                rec.put("agreementDate", payload.get("agreementDate"));
                            }
                            if (payload.containsKey("panelCapacity") && payload.get("panelCapacity") != null) {
                                rec.put("panelCapacity", payload.get("panelCapacity"));
                            }
                            if (payload.containsKey("solarType") && payload.get("solarType") != null) {
                                rec.put("solarType", payload.get("solarType"));
                                rec.put("netTypeName", payload.get("solarType"));
                            }
                            if (payload.containsKey("tariffType") && payload.get("tariffType") != null) {
                                rec.put("tariffType", payload.get("tariffType"));
                            }
                            if (payload.containsKey("bankCode") && payload.get("bankCode") != null) {
                                rec.put("bankCode", payload.get("bankCode"));
                            }
                            if (payload.containsKey("branchCode") && payload.get("branchCode") != null) {
                                rec.put("branchCode", payload.get("branchCode"));
                            }
                            if (payload.containsKey("bankAccountNo") && payload.get("bankAccountNo") != null) {
                                rec.put("bankAccountNo", payload.get("bankAccountNo"));
                            }
                            if (payload.containsKey("refNo") && payload.get("refNo") != null) {
                                rec.put("refNo", payload.get("refNo"));
                            }
                            if (payload.containsKey("unitRate") && payload.get("unitRate") != null) {
                                rec.put("unitRate", payload.get("unitRate"));
                            }
                            modified = true;
                        }
                    }
                    if (modified) {
                        snap.setFinalDataJson(objectMapper.writeValueAsString(list));
                        monthlyDirectorySnapshotRepository.save(snap);
                    }
                }
            }
        } catch (Exception ex) {
            log.warn("Failed to update customer in snapshots for account " + accountNo + ": " + ex.getMessage());
        }
    }

    // --- User (Customer Self-Service) Endpoints ---

    @GetMapping("/api/user/customers/{accountNo}")
    @PreAuthorize("hasRole('USER')")
    public ResponseEntity<?> userGetOwnCustomerDetails(@PathVariable String accountNo) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        UserDetailsImpl userDetails = (UserDetailsImpl) auth.getPrincipal();

        if (!userDetails.getUsername().equals(accountNo)) {
            return ResponseEntity.status(403)
                    .body(new MessageResponse("Access Denied: You can only view your own details."));
        }

        Optional<Customer> customer = customerRepository.findById(Objects.requireNonNull(accountNo));
        if (customer.isPresent()) {
            return ResponseEntity.ok(toSafeDto(customer.get()));
        }
        return ResponseEntity.notFound().build();
    }

    @GetMapping("/api/user/customers/{accountNo}/billing")
    @PreAuthorize("hasRole('USER')")
    public ResponseEntity<?> userGetOwnBillingHistory(@PathVariable String accountNo) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        UserDetailsImpl userDetails = (UserDetailsImpl) auth.getPrincipal();

        if (!userDetails.getUsername().equals(accountNo)) {
            return ResponseEntity.status(403)
                    .body(new MessageResponse("Access Denied: You can only view your own billing history."));
        }

        try {
            List<Map<String, Object>> dtoList = getCustomerBillingHistoryRecords(accountNo);
            return ResponseEntity.ok(dtoList);
        } catch (Exception ex) {
            log.error("GET /api/user/customers/" + accountNo + "/billing failed: " + ex.getMessage(), ex);
            return ResponseEntity.internalServerError().body(Map.of("message", "Failed to load billing history: " + ex.getMessage()));
        }
    }

    private List<Map<String, Object>> getCustomerBillingHistoryRecords(String accountNo) {
        if (accountNo == null || accountNo.trim().isEmpty()) {
            return Collections.emptyList();
        }
        String cleanAcc = accountNo.trim();
        List<Map<String, Object>> dtoList = new ArrayList<>();
        Set<String> seenDbSignatures = new HashSet<>();

        // 1. Database records from billingRecordRepository
        try {
            List<BillingRecord> history = billingRecordRepository.findByCustomerAccountNoOrderByFromDateDesc(cleanAcc);
            List<BillingRecord> ngenHistory = new ArrayList<>();
            for (BillingRecord br : history) {
                if (br.getUploadHistoryId() == null || 
                    br.getKwhImport() != null || 
                    br.getKwhExport() != null || 
                    br.getKwhSales() != null) {
                    ngenHistory.add(br);
                }
            }
            history = deduplicateTechnicalDuplicates(ngenHistory);
            for (BillingRecord br : history) {
                Map<String, Object> bDto = toBillingDto(br);
                dtoList.add(bDto);
                String mKey = str(bDto, "billingMonth");
                String fDate = str(bDto, "fromDate", "prevReadingDate");
                String tDate = str(bDto, "toDate", "currReadingDate");
                String ref = str(bDto, "refNo");
                String sig = (mKey != null ? mKey.trim().toLowerCase() : "") + "|" +
                             (fDate != null ? fDate.trim() : "") + "|" +
                             (tDate != null ? tDate.trim() : "") + "|" +
                             (ref != null ? ref.trim().toLowerCase() : "");
                seenDbSignatures.add(sig);
            }
        } catch (Exception ex) {
            log.warn("Error fetching DB billing records for " + cleanAcc + ": " + ex.getMessage());
        }

        // 2. Snapshot records from MonthlyDirectorySnapshot (permanent monthly billing runs)
        try {
            List<com.ceb.billing.entities.MonthlyDirectorySnapshot> snapshots =
                    monthlyDirectorySnapshotRepository != null ? monthlyDirectorySnapshotRepository.findAllByOrderByCreatedDateDesc() : Collections.emptyList();

            for (com.ceb.billing.entities.MonthlyDirectorySnapshot snap : snapshots) {
                if (snap == null) continue;
                String json = snap.getFinalDataJson();
                if (json == null || json.trim().isEmpty() || !json.contains(cleanAcc)) {
                    continue;
                }
                List<Map<String, Object>> list = null;
                if (snap.getId() != null && monthlyDirectoryHashService != null && monthlyDirectoryHashService.isCached(snap.getId())) {
                    Map<String, Object> snapDto = monthlyDirectoryHashService.getSnapshot(snap.getId());
                    if (snapDto != null && snapDto.get("records") instanceof List) {
                        @SuppressWarnings("unchecked")
                        List<Map<String, Object>> cachedList = (List<Map<String, Object>>) snapDto.get("records");
                        list = cachedList;
                    }
                }
                if (list == null) {
                    list = objectMapper.readValue(json, new com.fasterxml.jackson.core.type.TypeReference<List<Map<String, Object>>>() {});
                }
                if (list == null) continue;

                for (int i = 0; i < list.size(); i++) {
                    Map<String, Object> rec = list.get(i);
                    if (cleanAcc.equalsIgnoreCase(str(rec, "accountNo"))) {
                        String bMonth = snap.getBillingMonth() != null ? snap.getBillingMonth() : str(rec, "billingMonth");
                        String prevDate = str(rec, "prevReadingDate", "fromDate");
                        String currDate = str(rec, "currReadingDate", "toDate");
                        String refNo = str(rec, "refNo", "masterRefNo");

                        // Only skip if the exact same month, reading dates, and ref number was already loaded from DB
                        String sig = (bMonth != null ? bMonth.trim().toLowerCase() : "") + "|" +
                                     (prevDate != null ? prevDate.trim() : "") + "|" +
                                     (currDate != null ? currDate.trim() : "") + "|" +
                                     (refNo != null ? refNo.trim().toLowerCase() : "");

                        if (!sig.equals("|||") && seenDbSignatures.contains(sig)) {
                            continue;
                        }

                        Map<String, Object> snapDto = mapSnapshotRecordToBillingDto(rec, snap, i, cleanAcc);
                        dtoList.add(snapDto);
                    }
                }
            }
        } catch (Exception ex) {
            log.warn("Error extracting snapshot billing records for " + cleanAcc + ": " + ex.getMessage());
        }

        // 3. Cross-reference PaymentControlService dossier (for batch payment status and any extra months)
        if (paymentControlService != null) {
            try {
                Map<String, Object> dossier = paymentControlService.getCustomerMonthWisePaymentDossier(cleanAcc);
                if (dossier != null && dossier.get("months") instanceof List) {
                    List<?> months = (List<?>) dossier.get("months");
                    for (int mIdx = 0; mIdx < months.size(); mIdx++) {
                        Object mObj = months.get(mIdx);
                        if (mObj instanceof Map) {
                            @SuppressWarnings("unchecked")
                            Map<String, Object> m = (Map<String, Object>) mObj;
                            String bMonth = str(m, "billingMonth");
                            String pStatus = str(m, "paymentStatus");

                            boolean matched = false;
                            for (Map<String, Object> existing : dtoList) {
                                String exMonth = str(existing, "billingMonth");
                                if (exMonth != null && bMonth != null && exMonth.equalsIgnoreCase(bMonth.trim())) {
                                    if (pStatus != null && !pStatus.isEmpty()) {
                                        existing.put("status", pStatus);
                                        existing.put("paymentStatus", pStatus);
                                    }
                                    if (m.get("batchInfo") != null) {
                                        existing.put("batchInfo", m.get("batchInfo"));
                                    }
                                    matched = true;
                                    break;
                                }
                            }

                            if (!matched) {
                                Object recObj = m.get("record");
                                @SuppressWarnings("unchecked")
                                Map<String, Object> rec = (recObj instanceof Map) ? (Map<String, Object>) recObj : new LinkedHashMap<>();
                                Map<String, Object> synth = mapDossierMonthToBillingDto(m, rec, mIdx, cleanAcc);
                                dtoList.add(synth);
                            }
                        }
                    }
                }
            } catch (Exception ex) {
                log.warn("Error cross-referencing dossier billing records for " + cleanAcc + ": " + ex.getMessage());
            }
        }

        // 4. Sort newest first by reading/billing date or billingId
        dtoList.sort((a, b) -> {
            String dateA = str(a, "currReadingDate", "toDate", "fromDate", "prevReadingDate");
            String dateB = str(b, "currReadingDate", "toDate", "fromDate", "prevReadingDate");
            if (dateA != null && dateB != null) {
                int c = dateB.compareTo(dateA);
                if (c != 0) return c;
            } else if (dateA != null) {
                return -1;
            } else if (dateB != null) {
                return 1;
            }
            Long idA = a.get("billingId") instanceof Number ? ((Number) a.get("billingId")).longValue() : 0L;
            Long idB = b.get("billingId") instanceof Number ? ((Number) b.get("billingId")).longValue() : 0L;
            return Long.compare(idB, idA);
        });

        return dtoList;
    }

    private Map<String, Object> mapSnapshotRecordToBillingDto(Map<String, Object> rec,
            com.ceb.billing.entities.MonthlyDirectorySnapshot snap, int recordIndex, String cleanAcc) {
        Map<String, Object> dto = new LinkedHashMap<>();
        try {
            Long snapId = snap != null ? snap.getId() : 0L;
            long syntheticId = snapId * 100000L + recordIndex;
            dto.put("billingId", syntheticId);
            dto.put("accountNo", cleanAcc);

            String custName = str(rec, "customerName", "name", "masterName");
            dto.put("customerName", custName);

            String refNo = str(rec, "refNo", "masterRefNo");
            dto.put("refNo", refNo);

            String bMonth = snap != null && snap.getBillingMonth() != null ? snap.getBillingMonth()
                    : str(rec, "billingMonth");
            dto.put("billingMonth", bMonth);

            String div = snap != null && snap.getDivision() != null ? snap.getDivision()
                    : str(rec, "division", "snapshotDivision");
            dto.put("division", div);

            String prevDate = str(rec, "prevReadingDate", "fromDate");
            String currDate = str(rec, "currReadingDate", "toDate");
            dto.put("prevReadingDate", prevDate);
            dto.put("currReadingDate", currDate);
            dto.put("fromDate", prevDate != null ? prevDate : str(rec, "fromDate"));
            dto.put("toDate", currDate != null ? currDate : str(rec, "toDate"));

            Double kwhImp = dbl(rec, "kwhImport", "importUnits");
            Double kwhExp = dbl(rec, "kwhExport", "exportUnits");
            Double kwhSale = dbl(rec, "kwhSales", "netUnit");
            dto.put("kwhImport", kwhImp);
            dto.put("kwhExport", kwhExp);
            dto.put("kwhSales", kwhSale);
            dto.put("importUnits", kwhImp);
            dto.put("exportUnits", kwhExp);
            dto.put("netUnit", kwhSale);

            Double uCost = dbl(rec, "unitCost", "unitRate", "masterUnitRate");
            dto.put("unitCost", uCost);
            dto.put("unitRate", uCost);

            Double ePurchase = dbl(rec, "energyPurchase", "totalAmount");
            dto.put("energyPurchase", ePurchase);
            dto.put("totalAmount", ePurchase);

            dto.put("billingMode", str(rec, "billingMode", "solarType", "masterNetType"));
            dto.put("billCycle", str(rec, "billCycle"));

            Double setOff = dbl(rec, "billSetOff");
            Double retMoney = dbl(rec, "retentionMoney");
            dto.put("billSetOff", setOff != null ? setOff : 0.0);
            dto.put("retentionMoney", retMoney != null ? retMoney : 0.0);

            Double settled = dbl(rec, "paymentSettled", "payment");
            if (settled == null && ePurchase != null) {
                double so = setOff != null ? setOff : 0.0;
                settled = Math.max(0.0, ePurchase - so);
            }
            double settledVal = settled != null ? settled : 0.0;
            double stampDuty = settledVal >= 25000.0 ? 25.0 : 0.0;
            double amountPayable = Math.max(0.0, settledVal - stampDuty);

            dto.put("payment", settledVal);
            dto.put("paymentSettled", settledVal);
            dto.put("stampDuty", stampDuty);
            dto.put("amountPayable", Math.round(amountPayable * 100.0) / 100.0);
            dto.put("totalPayable", Math.round(amountPayable * 100.0) / 100.0);

            Double outBal = dbl(rec, "outstandingBalance");
            dto.put("outstandingBalance", outBal != null ? outBal : 0.0);

            dto.put("status", str(rec, "status", "paymentStatus"));
            dto.put("snapshotId", snapId);
            dto.put("snapshotIndex", recordIndex);
            dto.put("createdAt", snap != null && snap.getCreatedDate() != null ? snap.getCreatedDate().toString() : null);
        } catch (Exception ex) {
            log.warn("mapSnapshotRecordToBillingDto error: " + ex.getMessage());
        }
        return dto;
    }

    private Map<String, Object> mapDossierMonthToBillingDto(Map<String, Object> m, Map<String, Object> rec, int mIdx, String cleanAcc) {
        Map<String, Object> dto = new LinkedHashMap<>();
        try {
            Long snapId = m.get("snapshotId") instanceof Number ? ((Number) m.get("snapshotId")).longValue() : (long) mIdx;
            dto.put("billingId", snapId * 100000L + mIdx);
            dto.put("accountNo", cleanAcc);
            dto.put("customerName", str(rec, "customerName", "masterName", "name"));
            dto.put("refNo", str(rec, "refNo", "masterRefNo"));

            String bMonth = str(m, "billingMonth");
            if (bMonth == null) bMonth = str(rec, "billingMonth");
            dto.put("billingMonth", bMonth);

            String div = str(m, "division");
            if (div == null) div = str(rec, "division", "snapshotDivision");
            dto.put("division", div);

            String prevDate = str(rec, "prevReadingDate", "fromDate");
            String currDate = str(rec, "currReadingDate", "toDate");
            dto.put("prevReadingDate", prevDate);
            dto.put("currReadingDate", currDate);
            dto.put("fromDate", prevDate != null ? prevDate : str(rec, "fromDate"));
            dto.put("toDate", currDate != null ? currDate : str(rec, "toDate"));

            Double kwhImp = dbl(rec, "kwhImport", "importUnits");
            Double kwhExp = dbl(rec, "kwhExport", "exportUnits");
            Double kwhSale = dbl(rec, "kwhSales", "netUnit");
            dto.put("kwhImport", kwhImp);
            dto.put("kwhExport", kwhExp);
            dto.put("kwhSales", kwhSale);
            dto.put("importUnits", kwhImp);
            dto.put("exportUnits", kwhExp);
            dto.put("netUnit", kwhSale);

            Double uCost = dbl(rec, "unitCost", "unitRate", "masterUnitRate");
            dto.put("unitCost", uCost);
            dto.put("unitRate", uCost);

            Object finObj = m.get("financials");
            Map<?, ?> fin = (finObj instanceof Map) ? (Map<?, ?>) finObj : Collections.emptyMap();

            Double ePurchase = dbl(rec, "energyPurchase", "totalAmount");
            if (ePurchase == null && fin.containsKey("grossAmount")) {
                Object g = fin.get("grossAmount");
                if (g instanceof Number) ePurchase = ((Number) g).doubleValue();
            }
            dto.put("energyPurchase", ePurchase);
            dto.put("totalAmount", ePurchase);

            dto.put("billingMode", str(rec, "billingMode", "solarType", "masterNetType"));
            dto.put("billCycle", str(rec, "billCycle"));

            Double setOff = dbl(rec, "billSetOff");
            if (setOff == null && fin.containsKey("billSetOff")) {
                Object so = fin.get("billSetOff");
                if (so instanceof Number) setOff = ((Number) so).doubleValue();
            }
            Double retMoney = dbl(rec, "retentionMoney");
            if (retMoney == null && fin.containsKey("retentionMoney")) {
                Object rm = fin.get("retentionMoney");
                if (rm instanceof Number) retMoney = ((Number) rm).doubleValue();
            }
            dto.put("billSetOff", setOff != null ? setOff : 0.0);
            dto.put("retentionMoney", retMoney != null ? retMoney : 0.0);

            Double settled = dbl(rec, "paymentSettled", "payment");
            if (settled == null && fin.containsKey("currentPayment")) {
                Object cp = fin.get("currentPayment");
                if (cp instanceof Number) settled = ((Number) cp).doubleValue();
            }
            if (settled == null && ePurchase != null) {
                double so = setOff != null ? setOff : 0.0;
                settled = Math.max(0.0, ePurchase - so);
            }
            double settledVal = settled != null ? settled : 0.0;
            double stampDuty = settledVal >= 25000.0 ? 25.0 : 0.0;
            double amountPayable = Math.max(0.0, settledVal - stampDuty);

            dto.put("payment", settledVal);
            dto.put("paymentSettled", settledVal);
            dto.put("stampDuty", stampDuty);
            dto.put("amountPayable", Math.round(amountPayable * 100.0) / 100.0);
            dto.put("totalPayable", Math.round(amountPayable * 100.0) / 100.0);

            Double outBal = dbl(rec, "outstandingBalance");
            if (outBal == null && fin.containsKey("outstandingBalance")) {
                Object ob = fin.get("outstandingBalance");
                if (ob instanceof Number) outBal = ((Number) ob).doubleValue();
            }
            dto.put("outstandingBalance", outBal != null ? outBal : 0.0);

            dto.put("status", str(m, "paymentStatus"));
            dto.put("snapshotId", snapId);
            dto.put("snapshotIndex", m.get("snapshotIndex"));
        } catch (Exception ex) {
            log.warn("mapDossierMonthToBillingDto error: " + ex.getMessage());
        }
        return dto;
    }

    private Map<String, Object> toBillingDto(BillingRecord br) {
        Map<String, Object> dto = new LinkedHashMap<>();
        try {
            dto.put("billingId",        br.getBillingId());
            dto.put("accountNo",        br.getCustomer() != null ? br.getCustomer().getAccountNo() : null);
            dto.put("customerName",     br.getCustomer() != null ? br.getCustomer().getCustomerName() : null);
            dto.put("refNo",            br.getRefNo());
            dto.put("fromDate",         br.getFromDate()         != null ? br.getFromDate().toString()         : null);
            dto.put("toDate",           br.getToDate()           != null ? br.getToDate().toString()           : null);
            dto.put("prevReadingDate",  br.getPrevReadingDate()  != null ? br.getPrevReadingDate().toString()  : null);
            dto.put("currReadingDate",  br.getCurrReadingDate()  != null ? br.getCurrReadingDate().toString()  : null);
            dto.put("importUnits",      br.getImportUnits());
            dto.put("exportUnits",      br.getExportUnits());
            dto.put("netUnit",          br.getNetUnit());
            dto.put("unitCost",         br.getUnitCost());
            dto.put("totalAmount",      br.getTotalAmount());
            dto.put("billingMode",      br.getBillingMode());
            dto.put("billCycle",        br.getBillCycle());
            dto.put("billSetOff",       br.getBillSetOff());
            dto.put("retentionMoney",   br.getRetentionMoney());
            dto.put("payment",          br.getPayment());
            dto.put("energyPurchase",    br.getEnergyPurchase());
            dto.put("kwhImport",        br.getKwhImport());
            dto.put("kwhExport",        br.getKwhExport());
            dto.put("kwhSales",         br.getKwhSales());
            
            Double settled = br.getPaymentSettled() != null ? br.getPaymentSettled() : br.getPayment();
            if (settled == null && br.getEnergyPurchase() != null) {
                double setOff = br.getBillSetOff() != null ? br.getBillSetOff() : 0.0;
                settled = Math.max(0.0, br.getEnergyPurchase() - setOff);
            }
            double settledVal = settled != null ? settled : 0.0;
            double stampDuty = settledVal >= 25000.0 ? 25.0 : 0.0;
            double amountPayable = Math.max(0.0, settledVal - stampDuty);

            dto.put("paymentSettled",   br.getPaymentSettled() != null ? br.getPaymentSettled() : settledVal);
            dto.put("stampDuty",        stampDuty);
            dto.put("amountPayable",    Math.round(amountPayable * 100.0) / 100.0);
            dto.put("totalPayable",     Math.round(amountPayable * 100.0) / 100.0);
            dto.put("outstandingBalance", br.getOutstandingBalance());
            dto.put("uploadHistoryId",  br.getUploadHistoryId());
            dto.put("createdAt",        br.getCreatedAt() != null ? br.getCreatedAt().toString() : null);
        } catch (Exception ex) {
            log.warn("toBillingDto error for billing id " + br.getBillingId() + ": " + ex.getMessage());
        }
        return dto;
    }

    private Map<String, Object> getCustomerFieldMap(Customer customer) {
        Map<String, Object> map = new HashMap<>();
        map.put("customerName", customer.getCustomerName());
        map.put("customerAddress", customer.getCustomerAddress());
        map.put("mobileNo", customer.getMobileNo());
        map.put("agreementDate", customer.getAgreementDate() != null ? customer.getAgreementDate().toString() : null);
        map.put("panelCapacity", customer.getPanelCapacity());
        map.put("bankCode", customer.getBankCode());
        map.put("branchCode", customer.getBranchCode());
        map.put("bankAccountNo", customer.getBankAccountNo());
        map.put("solarType", customer.getSolarType());
        map.put("refNo", customer.getRefNo());
        map.put("unitRate", customer.getUnitRate());
        map.put("tariffType", customer.getTariffType());
        map.put("costCodeId", customer.getCostCode() != null ? customer.getCostCode().getId() : null);
        map.put("costCode", customer.getCostCode() != null ? customer.getCostCode().getCostCode() : null);
        map.put("netTypeId", customer.getNetType() != null ? customer.getNetType().getId() : null);
        map.put("netTypeName", customer.getNetType() != null ? customer.getNetType().getName() : null);
        map.put("expenseCodeId", customer.getExpenseCode() != null ? customer.getExpenseCode().getId() : null);
        map.put("expenseCode", customer.getExpenseCode() != null ? customer.getExpenseCode().getExpCode() : null);
        return map;
    }

    @PostMapping("/api/admin/customers")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> adminCreateCustomer(@RequestBody Map<String, Object> payload) {
        try {
            String accountNo = (String) payload.get("accountNo");
            if (accountNo == null || accountNo.trim().length() != 10 || !accountNo.trim().matches("\\d+")) {
                return ResponseEntity.badRequest().body(new MessageResponse("Account number must be a valid 10-digit numeric string."));
            }
            Optional<Customer> optCustomer = customerRepository.findById(Objects.requireNonNull(accountNo.trim()));
            if (optCustomer.isPresent()) {
                return ResponseEntity.badRequest().body(new MessageResponse("Customer account already exists: " + accountNo));
            }
            Customer customer = new Customer();
            customer.setAccountNo(accountNo.trim());
            applyCustomerEdits(customer, payload);
            excelValidationService.revalidateCustomer(customer);
            Customer saved = customerRepository.save(customer);
            if (customerHashIndexService != null) {
                customerHashIndexService.putOrUpdate(saved);
            }

            String actor = SecurityContextHolder.getContext().getAuthentication().getName();
            auditLogService.log("CUSTOMER_CREATE", "Admin " + actor + " manually created customer account: " + accountNo);
            return ResponseEntity.ok(customer);
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(new MessageResponse("Failed to create customer: " + e.getMessage()));
        }
    }

    @PostMapping("/api/officer/customers")
    @PreAuthorize("hasRole('OFFICER') or hasRole('ADMIN')")
    public ResponseEntity<?> officerCreateCustomer(@RequestBody Map<String, Object> payload) {
        try {
            String accountNo = (String) payload.get("accountNo");
            if (accountNo == null || accountNo.trim().length() != 10 || !accountNo.trim().matches("\\d+")) {
                return ResponseEntity.badRequest().body(new MessageResponse("Account number must be a valid 10-digit numeric string."));
            }
            Optional<Customer> optCustomer = customerRepository.findById(Objects.requireNonNull(accountNo.trim()));
            if (optCustomer.isPresent()) {
                return ResponseEntity.badRequest().body(new MessageResponse("Customer account already exists: " + accountNo));
            }
            String username = SecurityContextHolder.getContext().getAuthentication().getName();
            ObjectMapper objectMapper = new ObjectMapper();
            objectMapper.registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule());

            String newJson = objectMapper.writeValueAsString(payload);
            ApprovalRequest request = new ApprovalRequest(
                    null,
                    accountNo.trim(),
                    username,
                    "{}",
                    newJson,
                    "PENDING",
                    "CREATE",
                    "CUSTOMER"
            );
            request.setDivision(payload.get("division") == null ? null : payload.get("division").toString());
            approvalRequestRepository.save(request);
            auditLogService.log("CUSTOMER_CREATE_REQUEST", "Officer " + username + " submitted manual customer creation request for " + accountNo);

            Map<String, Object> response = new HashMap<>();
            response.put("requestId", request.getRequestId());
            response.put("status", "PENDING");
            response.put("message", "Manual customer creation request queued for approval.");
            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(new MessageResponse("Failed to queue creation request: " + e.getMessage()));
        }
    }

    @DeleteMapping("/api/admin/customers/{accountNo}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> adminDeleteCustomer(@PathVariable String accountNo) {
        String normalizedAccountNo = accountNo != null ? accountNo.trim() : "";
        Optional<Customer> optCustomer = customerRepository.findById(Objects.requireNonNull(normalizedAccountNo));
        Optional<Map<String, Object>> snapshotCustomer = optCustomer.isEmpty()
                ? findSnapshotCustomerRecord(normalizedAccountNo)
                : Optional.empty();
        if (optCustomer.isEmpty() && snapshotCustomer.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        
        long activeRecordsCount = billingRecordRepository.countByCustomerAccountNo(normalizedAccountNo);
        if (activeRecordsCount > 0) {
            return ResponseEntity.badRequest().body(new MessageResponse("Cannot delete customer account " + normalizedAccountNo + " because they have " + activeRecordsCount + " active billing records. Delete the billing records first."));
        }

        if (optCustomer.isPresent()) {
            customerRepository.delete(Objects.requireNonNull(optCustomer.get()));
        }
        if (customerHashIndexService != null) {
            customerHashIndexService.evict(normalizedAccountNo);
        }
        removeCustomerFromSnapshots(normalizedAccountNo);
        monthlyRecordsCache.clear();

        String actor = SecurityContextHolder.getContext().getAuthentication().getName();
        auditLogService.log("CUSTOMER_DELETE", "Admin " + actor + " manually deleted customer account: " + normalizedAccountNo);

        alertService.resolveAlertsForRemovedCustomer(normalizedAccountNo, actor);
        com.ceb.billing.services.AlertService.clearOrphanCountCache();
        com.ceb.billing.controllers.DashboardController.invalidateCache();

        return ResponseEntity.ok(new MessageResponse("Customer account deleted successfully."));
    }

    @DeleteMapping("/api/officer/customers/{accountNo}")
    @PreAuthorize("hasRole('OFFICER') or hasRole('ADMIN')")
    public ResponseEntity<?> officerDeleteCustomer(@PathVariable @NonNull String accountNo) {
        String normalizedAccountNo = accountNo.trim();
        Optional<Customer> optCustomer = customerRepository.findById(Objects.requireNonNull(normalizedAccountNo));
        Optional<Map<String, Object>> snapshotCustomer = optCustomer.isEmpty()
                ? findSnapshotCustomerRecord(normalizedAccountNo)
                : Optional.empty();
        if (optCustomer.isEmpty() && snapshotCustomer.isEmpty()) {
            return ResponseEntity.status(404)
                    .body(new MessageResponse("Customer account " + normalizedAccountNo + " was not found."));
        }
        
        long activeRecordsCount = billingRecordRepository.countByCustomerAccountNo(normalizedAccountNo);
        if (activeRecordsCount > 0) {
            return ResponseEntity.badRequest().body(new MessageResponse("Cannot delete customer account " + normalizedAccountNo + " because they have " + activeRecordsCount + " active billing records."));
        }

        try {
            String username = SecurityContextHolder.getContext().getAuthentication().getName();
            ObjectMapper objectMapper = new ObjectMapper();
            objectMapper.registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule());

            Map<String, Object> oldMap = optCustomer.isPresent()
                    ? getCustomerFieldMap(optCustomer.get())
                    : snapshotCustomer.orElseThrow();
            String oldJson = objectMapper.writeValueAsString(oldMap);

            ApprovalRequest request = new ApprovalRequest(
                    null,
                    normalizedAccountNo,
                    username,
                    oldJson,
                    "{}",
                    "PENDING",
                    "DELETE",
                    "CUSTOMER"
            );
            request.setDivision(optCustomer.isPresent() ? optCustomer.get().getDivision() : null);
            approvalRequestRepository.save(request);
            flagPendingApprovalInSnapshots(normalizedAccountNo);
            monthlyRecordsCache.clear();
            auditLogService.log("CUSTOMER_DELETE_REQUEST", "Officer " + username + " submitted deletion request for customer account " + normalizedAccountNo);

            Map<String, Object> response = new HashMap<>();
            response.put("requestId", request.getRequestId());
            response.put("status", "PENDING");
            response.put("message", "Customer deletion request queued for approval.");
            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(new MessageResponse("Failed to queue deletion request: " + e.getMessage()));
        }
    }

    private void applyCustomerEdits(Customer customer, Map<String, Object> values) {
        if (values.containsKey("customerName"))
            customer.setCustomerName((String) values.get("customerName"));
        if (values.containsKey("customerAddress"))
            customer.setCustomerAddress((String) values.get("customerAddress"));
        if (values.containsKey("mobileNo"))
            customer.setMobileNo((String) values.get("mobileNo"));
        if (values.containsKey("agreementDate") && values.get("agreementDate") != null && !values.get("agreementDate").toString().isEmpty()) {
            customer.setAgreementDate(java.time.LocalDate.parse((String) values.get("agreementDate")));
        }
        if (values.containsKey("panelCapacity") && values.get("panelCapacity") != null && !values.get("panelCapacity").toString().isEmpty()) {
            customer.setPanelCapacity(Double.valueOf(values.get("panelCapacity").toString()));
        }
        if (values.containsKey("bankCode"))
            customer.setBankCode((String) values.get("bankCode"));
        if (values.containsKey("branchCode"))
            customer.setBranchCode((String) values.get("branchCode"));
        if (values.containsKey("bankAccountNo"))
            customer.setBankAccountNo((String) values.get("bankAccountNo"));
        if (values.containsKey("solarType"))
            customer.setSolarType((String) values.get("solarType"));
        if (values.containsKey("refNo"))
            customer.setRefNo((String) values.get("refNo"));
        if (values.containsKey("unitRate") && values.get("unitRate") != null && !values.get("unitRate").toString().isEmpty())
            customer.setUnitRate(Double.valueOf(values.get("unitRate").toString()));
        if (values.containsKey("tariffType"))
            customer.setTariffType((String) values.get("tariffType"));

        if (values.containsKey("costCodeId") && values.get("costCodeId") != null && !values.get("costCodeId").toString().isEmpty()) {
            long ccId = Long.parseLong(values.get("costCodeId").toString());
            customer.setCostCode(costCodeRepository.findById(ccId).orElse(null));
        } else if (values.containsKey("costCode") && values.get("costCode") != null && !values.get("costCode").toString().isEmpty()) {
            String ccCode = values.get("costCode").toString();
            customer.setCostCode(costCodeRepository.findByCostCode(ccCode).orElse(null));
        }

        if (values.containsKey("netTypeId") && values.get("netTypeId") != null && !values.get("netTypeId").toString().isEmpty()) {
            long ntId = Long.parseLong(values.get("netTypeId").toString());
            customer.setNetType(netTypeRepository.findById(ntId).orElse(null));
        } else if (values.containsKey("netTypeName") && values.get("netTypeName") != null && !values.get("netTypeName").toString().isEmpty()) {
            String ntName = values.get("netTypeName").toString();
            customer.setNetType(netTypeRepository.findByName(ntName).orElse(null));
        } else if (values.containsKey("solarType") && values.get("solarType") != null && !values.get("solarType").toString().isEmpty()) {
            String ntName = values.get("solarType").toString();
            customer.setNetType(netTypeRepository.findByName(ntName).orElse(null));
        }

        // Recalculate Expense Code automatically based on Solar Type and Tariff Type
        String derivedL = ExcelValidationService.deriveLCode(customer.getSolarType(), customer.getTariffType());
        if (derivedL != null && !derivedL.isEmpty()) {
            customer.setExpenseCode(expenseCodeRepository.findByExpCode(derivedL).orElse(null));
        } else {
            customer.setExpenseCode(null);
        }
    }

    private List<BillingRecord> deduplicateTechnicalDuplicates(List<BillingRecord> history) {
        if (history == null || history.isEmpty()) {
            return history;
        }
        List<BillingRecord> uniqueRecords = new ArrayList<>();
        for (BillingRecord record : history) {
            boolean isTechnicalDuplicate = false;
            for (BillingRecord existing : uniqueRecords) {
                if (isSameTechnicalRecord(record, existing)) {
                    isTechnicalDuplicate = true;
                    break;
                }
            }
            if (!isTechnicalDuplicate) {
                uniqueRecords.add(record);
            }
        }
        return uniqueRecords;
    }

    private boolean isSameTechnicalRecord(BillingRecord r1, BillingRecord r2) {
        if (r1 == null || r2 == null) return false;

        String acc1 = r1.getCustomer() != null ? r1.getCustomer().getAccountNo() : null;
        String acc2 = r2.getCustomer() != null ? r2.getCustomer().getAccountNo() : null;
        if (!Objects.equals(acc1, acc2)) return false;

        if (!Objects.equals(r1.getRefNo(), r2.getRefNo())) return false;
        if (!Objects.equals(r1.getFromDate(), r2.getFromDate())) return false;
        if (!Objects.equals(r1.getToDate(), r2.getToDate())) return false;

        if (!Objects.equals(r1.getPrevReadingDate(), r2.getPrevReadingDate())) return false;
        if (!Objects.equals(r1.getCurrReadingDate(), r2.getCurrReadingDate())) return false;

        if (!Objects.equals(r1.getImportUnits(), r2.getImportUnits())) return false;
        if (!Objects.equals(r1.getExportUnits(), r2.getExportUnits())) return false;
        if (!Objects.equals(r1.getNetUnit(), r2.getNetUnit())) return false;
        if (!Objects.equals(r1.getUnitCost(), r2.getUnitCost())) return false;
        if (!Objects.equals(r1.getTotalAmount(), r2.getTotalAmount())) return false;
        if (!Objects.equals(r1.getBillingMode(), r2.getBillingMode())) return false;

        if (!Objects.equals(r1.getBillCycle(), r2.getBillCycle())) return false;
        if (!Objects.equals(r1.getBillSetOff(), r2.getBillSetOff())) return false;
        if (!Objects.equals(r1.getRetentionMoney(), r2.getRetentionMoney())) return false;
        if (!Objects.equals(r1.getPayment(), r2.getPayment())) return false;
        if (!Objects.equals(r1.getEnergyPurchase(), r2.getEnergyPurchase())) return false;

        if (!Objects.equals(r1.getKwhImport(), r2.getKwhImport())) return false;
        if (!Objects.equals(r1.getKwhExport(), r2.getKwhExport())) return false;
        if (!Objects.equals(r1.getKwhSales(), r2.getKwhSales())) return false;
        if (!Objects.equals(r1.getPaymentSettled(), r2.getPaymentSettled())) return false;
        if (!Objects.equals(r1.getUploadHistoryId(), r2.getUploadHistoryId())) return false;

        return true;
    }
}
