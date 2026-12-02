package com.ceb.billing.services;

import com.ceb.billing.entities.ImportSession;
import com.ceb.billing.repositories.ImportSessionRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

public class MainDatasetMissingCebTest {

    private static final Long SESSION_ID = 99001L;

    private MultiFileImportService service;
    private ImportSession session;

    @BeforeEach
    void setUp() {
        service = new MultiFileImportService();
        session = new ImportSession();
        session.setId(SESSION_ID);
        session.setStage("NPAY_APPROVED");

        ImportSessionRepository sessionRepo = (ImportSessionRepository) Proxy.newProxyInstance(
                ImportSessionRepository.class.getClassLoader(),
                new Class<?>[]{ImportSessionRepository.class},
                (proxy, method, args) -> {
                    String name = method.getName();
                    if ("findById".equals(name)) {
                        return Optional.of(session);
                    }
                    if ("save".equals(name)) {
                        return args[0];
                    }
                    throw new UnsupportedOperationException("Unexpected call: " + name);
                }
        );

        AuditLogService auditLogService = new AuditLogService() {
            @Override
            public void log(String action, String details) {
                // no-op for unit test
            }
        };

        ReflectionTestUtils.setField(service, "sessionRepository", sessionRepo);
        ReflectionTestUtils.setField(service, "auditLogService", auditLogService);
        clearSessionCaches();
    }

    @AfterEach
    void tearDown() {
        clearSessionCaches();
    }

    @SuppressWarnings("unchecked")
    private void clearSessionCaches() {
        for (String cacheName : List.of(
                "CEB_DATA_CACHE", "MASTER_DATA_CACHE", "NGEN_DATA_CACHE", "NPAY_DATA_CACHE",
                "MAIN_DATA_CACHE", "MAIN_DUP_CACHE", "MAIN_REJECTED_CACHE")) {
            Map<Long, ?> cache = (Map<Long, ?>) ReflectionTestUtils.getField(MultiFileImportService.class, cacheName);
            if (cache != null) {
                cache.remove(SESSION_ID);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private Map<Long, List<Map<String, Object>>> getStaticCache(String fieldName) {
        return (Map<Long, List<Map<String, Object>>>) ReflectionTestUtils.getField(MultiFileImportService.class, fieldName);
    }

    private Map<String, Object> sampleMasterRow(String accountNo, String name) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("accountNo", accountNo);
        m.put("customerName", name);
        m.put("refNo", "REF-" + accountNo);
        m.put("solarType", "ACCOUNTING");
        return m;
    }

    private Map<String, Object> sampleCebRow(String accountNo, String name, String prev, String curr) {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("accountNo", accountNo);
        c.put("customerName", name);
        c.put("prevReadingDate", prev);
        c.put("currReadingDate", curr);
        return c;
    }

    private Map<String, Object> sampleNgenRow(String accountNo) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("accountNo", accountNo);
        n.put("rowNum", 1);
        n.put("kwhImport", 127.0);
        n.put("kwhExport", 921.0);
        n.put("kwhSales", 0.0);
        n.put("ngenUnitRate", 90.67);
        n.put("salesAmount", 29378.00);
        n.put("billSetOff", 84.07);
        n.put("retentionMoney", 0.0);
        n.put("paymentSettled", 29293.93);
        n.put("outstandingBalance", 0.0);
        n.put("ngenNetType", "ACCOUNTING");
        return n;
    }

    private Map<String, Object> sampleNpayRow(String accountNo, String name, double payment) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("accountNo", accountNo);
        p.put("rowNum", 1);
        p.put("npayName", name);
        p.put("npayNetType", "ACCOUNTING");
        p.put("energyPurchase", 29378.00);
        p.put("billSetOff", 84.07);
        p.put("retentionMoney", 0.0);
        p.put("payment", payment);
        return p;
    }

    @Test
    @SuppressWarnings("unchecked")
    void generateAndApproveMainDataset_missingCebWithNgenAndNpay_isValid() throws Exception {
        String missingCebAcc = "3220975208";
        String completeAcc = "1111111111";

        getStaticCache("MASTER_DATA_CACHE").put(SESSION_ID, List.of(
                sampleMasterRow(missingCebAcc, "Test Solar Customer"),
                sampleMasterRow(completeAcc, "Complete Customer")
        ));
        // CEB Assist has completeAcc, but missingCebAcc is absent from CEB Assist
        getStaticCache("CEB_DATA_CACHE").put(SESSION_ID, List.of(
                sampleCebRow(completeAcc, "Complete Customer", "2026-06-08", "2026-07-09")
        ));
        getStaticCache("NGEN_DATA_CACHE").put(SESSION_ID, List.of(
                sampleNgenRow(missingCebAcc),
                sampleNgenRow(completeAcc)
        ));
        getStaticCache("NPAY_DATA_CACHE").put(SESSION_ID, List.of(
                sampleNpayRow(missingCebAcc, "Test Solar Customer", 29293.93),
                sampleNpayRow(completeAcc, "Complete Customer", 29293.93)
        ));

        service.generateMainDataset(SESSION_ID);

        List<Map<String, Object>> mainRows = service.getMainDataset(SESSION_ID);
        Map<String, Object> row = mainRows.stream()
                .filter(r -> missingCebAcc.equals(r.get("accountNo")))
                .findFirst()
                .orElseThrow();

        assertEquals(false, row.get("hasCeb"));
        assertEquals(true, row.get("hasNgen"));
        assertEquals(true, row.get("hasNpay"));
        assertEquals("VALID", row.get("status"));
        assertTrue(((List<String>) row.get("errors")).isEmpty(), "Expected no errors but got: " + row.get("errors"));
        assertTrue(((List<String>) row.get("warnings")).isEmpty(), "Expected no warnings but got: " + row.get("warnings"));
        assertTrue(((List<String>) row.get("missingFields")).isEmpty(), "Expected no missingFields but got: " + row.get("missingFields"));
        assertNull(row.get("rejected"));

        // Step 5 Revalidate must preserve VALID status
        List<Map<String, Object>> revalidated = service.revalidateMainDataset(SESSION_ID, null);
        Map<String, Object> revalRow = revalidated.stream()
                .filter(r -> missingCebAcc.equals(r.get("accountNo")))
                .findFirst()
                .orElseThrow();
        assertEquals("VALID", revalRow.get("status"));
        assertTrue(((List<String>) revalRow.get("errors")).isEmpty());
        assertTrue(((List<String>) revalRow.get("warnings")).isEmpty());

        // Step 5 Approve must succeed cleanly and keep the row in MAIN_DATA_CACHE
        Map<String, Object> approveResult = service.approveMainDataset(SESSION_ID, "admin", null);
        assertEquals("MAIN_DATASET_APPROVED", approveResult.get("stage"));
        assertTrue(service.getMainDataset(SESSION_ID).stream().anyMatch(r -> missingCebAcc.equals(r.get("accountNo"))));
    }

    @Test
    @SuppressWarnings("unchecked")
    void revalidateMergedRow_missingCebRulesPreserveOtherErrorsAndRejections() throws Exception {
        Method revalidate = MultiFileImportService.class.getDeclaredMethod("revalidateMergedRow", Map.class);
        revalidate.setAccessible(true);

        // 1. Missing CEB + missing NGEN (only NPAY present) -> ERROR (missing CEB + missing NGEN)
        Map<String, Object> onlyNpay = new LinkedHashMap<>();
        onlyNpay.put("accountNo", "3220975208");
        onlyNpay.put("hasCeb", false);
        onlyNpay.put("hasNgen", false);
        onlyNpay.put("hasNpay", true);
        onlyNpay.put("npayName", "Customer A");
        onlyNpay.put("npayNetType", "ACCOUNTING");
        onlyNpay.put("npayEnergyPurchase", 1000.0);
        onlyNpay.put("npayBillSetOff", 0.0);
        onlyNpay.put("npayRetentionMoney", 0.0);
        onlyNpay.put("npayPayment", 1000.0);
        revalidate.invoke(service, onlyNpay);

        assertEquals("ERROR", onlyNpay.get("status"));
        assertTrue(((List<String>) onlyNpay.get("errors")).contains("No CEB Assist data found for this account"));
        assertTrue(((List<String>) onlyNpay.get("errors")).contains("No NGEN billing data found for this account"));

        // 2. Missing CEB + NGEN + NPAY with payment == 0 -> REJECTED
        Map<String, Object> zeroPay = new LinkedHashMap<>();
        zeroPay.put("accountNo", "3220975209");
        zeroPay.put("hasCeb", false);
        zeroPay.put("hasNgen", true);
        zeroPay.put("hasNpay", true);
        zeroPay.put("kwhImport", 100.0);
        zeroPay.put("kwhExport", 100.0);
        zeroPay.put("kwhSales", 0.0);
        zeroPay.put("ngenUnitRate", 37.0);
        zeroPay.put("salesAmount", 0.0);
        zeroPay.put("billSetOff", 0.0);
        zeroPay.put("retentionMoney", 0.0);
        zeroPay.put("paymentSettled", 0.0);
        zeroPay.put("ngenNetType", "ACCOUNTING");
        zeroPay.put("npayName", "Customer B");
        zeroPay.put("npayNetType", "ACCOUNTING");
        zeroPay.put("npayEnergyPurchase", 0.0);
        zeroPay.put("npayBillSetOff", 0.0);
        zeroPay.put("npayRetentionMoney", 0.0);
        zeroPay.put("npayPayment", 0.0);
        revalidate.invoke(service, zeroPay);

        assertEquals("REJECTED", zeroPay.get("status"));
        assertEquals(true, zeroPay.get("rejected"));

        // 3. Present CEB (hasCeb = true) with blank reading dates -> still ERROR
        Map<String, Object> cebBlankDates = new LinkedHashMap<>();
        cebBlankDates.put("accountNo", "3220975210");
        cebBlankDates.put("hasCeb", true);
        cebBlankDates.put("prevReadingDate", "");
        cebBlankDates.put("currReadingDate", "");
        cebBlankDates.put("hasNgen", true);
        cebBlankDates.put("hasNpay", true);
        cebBlankDates.put("kwhImport", 100.0);
        cebBlankDates.put("kwhExport", 200.0);
        cebBlankDates.put("kwhSales", 100.0);
        cebBlankDates.put("ngenUnitRate", 37.0);
        cebBlankDates.put("salesAmount", 3700.0);
        cebBlankDates.put("billSetOff", 0.0);
        cebBlankDates.put("retentionMoney", 0.0);
        cebBlankDates.put("paymentSettled", 3700.0);
        cebBlankDates.put("ngenNetType", "ACCOUNTING");
        cebBlankDates.put("npayName", "Customer C");
        cebBlankDates.put("npayNetType", "ACCOUNTING");
        cebBlankDates.put("npayEnergyPurchase", 3700.0);
        cebBlankDates.put("npayBillSetOff", 0.0);
        cebBlankDates.put("npayRetentionMoney", 0.0);
        cebBlankDates.put("npayPayment", 3700.0);
        revalidate.invoke(service, cebBlankDates);

        assertEquals("ERROR", cebBlankDates.get("status"));
        assertTrue(((List<String>) cebBlankDates.get("errors")).contains("Missing value: Previous Reading Date (CEB)"));
        assertTrue(((List<String>) cebBlankDates.get("errors")).contains("Missing value: Current Reading Date (CEB)"));
    }
}
