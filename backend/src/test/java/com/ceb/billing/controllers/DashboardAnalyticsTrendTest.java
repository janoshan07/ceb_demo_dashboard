package com.ceb.billing.controllers;

import com.ceb.billing.entities.MonthlyDirectorySnapshot;
import com.ceb.billing.repositories.BillingRecordRepository;
import com.ceb.billing.repositories.CustomerRepository;
import com.ceb.billing.repositories.MonthlyDirectorySnapshotRepository;
import com.ceb.billing.services.PaymentControlService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.jpa.repository.Query;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

class DashboardAnalyticsTrendTest {

    private DashboardController dashboardController;
    private List<MonthlyDirectorySnapshot> approvedSnapshots;
    private List<Map<String, Object>> canonicalRecords;
    private long billingCount;
    private AtomicBoolean billingMonthlyQueryCalled;
    private List<Object[]> billingMonthlyRows;

    @BeforeEach
    void setUp() {
        DashboardController.invalidateCache();
        dashboardController = new DashboardController();
        approvedSnapshots = new ArrayList<>();
        canonicalRecords = new ArrayList<>();
        billingCount = 0L;
        billingMonthlyQueryCalled = new AtomicBoolean(false);
        billingMonthlyRows = new ArrayList<>();

        BillingRecordRepository billingRepo = (BillingRecordRepository) Proxy.newProxyInstance(
                BillingRecordRepository.class.getClassLoader(),
                new Class<?>[]{BillingRecordRepository.class},
                (proxy, method, args) -> {
                    switch (method.getName()) {
                        case "count":
                            return billingCount;
                        case "sumTotalImports":
                            return 300.0;
                        case "sumTotalExports":
                            return 800.0;
                        case "getMonthlyAnalyticsReport":
                            billingMonthlyQueryCalled.set(true);
                            return billingMonthlyRows;
                        case "getTop10SolarExporters":
                        case "getTop10ImportConsumers":
                        case "getBranchWiseAnalytics":
                            return Collections.emptyList();
                        default:
                            return null;
                    }
                }
        );

        CustomerRepository customerRepo = (CustomerRepository) Proxy.newProxyInstance(
                CustomerRepository.class.getClassLoader(),
                new Class<?>[]{CustomerRepository.class},
                (proxy, method, args) -> {
                    if ("getSolarTypeDistribution".equals(method.getName())) {
                        return Collections.emptyList();
                    }
                    return null;
                }
        );

        MonthlyDirectorySnapshotRepository snapshotRepo = (MonthlyDirectorySnapshotRepository) Proxy.newProxyInstance(
                MonthlyDirectorySnapshotRepository.class.getClassLoader(),
                new Class<?>[]{MonthlyDirectorySnapshotRepository.class},
                (proxy, method, args) -> {
                    if ("findByStatusOrderByCreatedDateDesc".equals(method.getName())) {
                        return approvedSnapshots;
                    }
                    return Collections.emptyList();
                }
        );

        PaymentControlService pcs = new PaymentControlService() {
            @Override
            public List<Map<String, Object>> loadCanonicalRecords(String billingPeriod, String division) {
                return canonicalRecords;
            }

            @Override
            public Map<String, Object> getCanonicalSummary(String billingPeriod, String division) {
                return Collections.emptyMap();
            }
        };

        ReflectionTestUtils.setField(dashboardController, "billingRecordRepository", billingRepo);
        ReflectionTestUtils.setField(dashboardController, "customerRepository", customerRepo);
        ReflectionTestUtils.setField(dashboardController, "monthlyDirectorySnapshotRepository", snapshotRepo);
        ReflectionTestUtils.setField(dashboardController, "paymentControlService", pcs);
    }

    @Test
    @DisplayName("Prefers approved snapshot billingMonth trends even when billing_records is non-empty")
    void usesApprovedSnapshotsWhenBillingRecordsExist() {
        billingCount = 1827L;
        MonthlyDirectorySnapshot snap = new MonthlyDirectorySnapshot();
        snap.setId(1L);
        snap.setBillingMonth("July 2026");
        snap.setStatus("APPROVED");
        approvedSnapshots.add(snap);

        Map<String, Object> r1 = new HashMap<>();
        r1.put("accountNo", "3292850819");
        r1.put("customerName", "Alice");
        r1.put("energyPurchase", 50000.0);
        r1.put("kwhImport", 100.0);
        r1.put("kwhExport", 600.0);
        r1.put("solarType", "Net Metering");
        r1.put("division", "Trincomalee");
        r1.put("billingMonth", "July 2026");
        canonicalRecords.add(r1);

        ResponseEntity<?> response = dashboardController.getAdminDashboardAnalytics();
        assertEquals(200, response.getStatusCode().value());
        assertFalse(billingMonthlyQueryCalled.get(), "Should use canonical snapshot billingMonth instead of billing_records query");

        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) response.getBody();
        assertNotNull(body);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> trend = (List<Map<String, Object>>) body.get("monthlyTrend");
        assertEquals(1, trend.size());
        assertEquals(2026, trend.get(0).get("year"));
        assertEquals(7, trend.get(0).get("month"));
        assertEquals(50000.0, (Double) trend.get(0).get("revenue"));
        assertEquals(500.0, (Double) trend.get(0).get("netUnits"));
    }

    @Test
    @DisplayName("Falls back to billing_records monthly report when no approved snapshots exist")
    void fallsBackToBillingRecordsWhenNoApprovedSnapshots() {
        billingCount = 10L;
        billingMonthlyRows.add(new Object[]{2026, 7, 138853691.0, 232031.0, 4737620.0, 4505589.0});

        ResponseEntity<?> response = dashboardController.getAdminDashboardAnalytics();
        assertEquals(200, response.getStatusCode().value());
        assertTrue(billingMonthlyQueryCalled.get());

        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) response.getBody();
        assertNotNull(body);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> trend = (List<Map<String, Object>>) body.get("monthlyTrend");
        assertEquals(1, trend.size());
        assertEquals(2026, trend.get(0).get("year"));
        assertEquals(7, trend.get(0).get("month"));
        assertEquals(138853691.0, (Double) trend.get(0).get("revenue"));
        assertEquals(4505589.0, (Double) trend.get(0).get("netUnits"));
    }

    @Test
    @DisplayName("BillingRecordRepository monthly queries group by billing cycle end date (toDate), not prevReadingDate (fromDate)")
    void billingRecordMonthlyQueriesGroupByToDate() throws NoSuchMethodException {
        Method analyticsMethod = BillingRecordRepository.class.getMethod("getMonthlyAnalyticsReport");
        Query analyticsQuery = analyticsMethod.getAnnotation(Query.class);
        assertNotNull(analyticsQuery);
        assertTrue(analyticsQuery.value().contains("YEAR(b.toDate)") && analyticsQuery.value().contains("MONTH(b.toDate)"));
        assertFalse(analyticsQuery.value().contains("b.fromDate"));

        Method revenueMethod = BillingRecordRepository.class.getMethod("getMonthlyRevenueReport");
        Query revenueQuery = revenueMethod.getAnnotation(Query.class);
        assertNotNull(revenueQuery);
        assertTrue(revenueQuery.value().contains("YEAR(b.toDate)") && revenueQuery.value().contains("MONTH(b.toDate)"));
        assertFalse(revenueQuery.value().contains("b.fromDate"));
    }
}
