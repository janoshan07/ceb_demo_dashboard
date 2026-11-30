package com.ceb.billing.services;

import com.ceb.billing.entities.MonthlyDirectorySnapshot;
import com.ceb.billing.repositories.MonthlyDirectorySnapshotRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Proxy;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

public class MonthlyDirectorySoftDeleteTest {

    private MonthlyDirectoryService monthlyDirectoryService;
    private MonthlyDirectorySnapshotRepository snapshotRepository;
    private MonthlyDirectoryCleanupService cleanupService;

    private Map<Long, MonthlyDirectorySnapshot> dbSnapshots;
    private AtomicBoolean backgroundCleanupCalled;

    @BeforeEach
    void setUp() {
        monthlyDirectoryService = new MonthlyDirectoryService();
        dbSnapshots = new HashMap<>();
        backgroundCleanupCalled = new AtomicBoolean(false);

        snapshotRepository = (MonthlyDirectorySnapshotRepository) Proxy.newProxyInstance(
                MonthlyDirectorySnapshotRepository.class.getClassLoader(),
                new Class<?>[]{MonthlyDirectorySnapshotRepository.class},
                (proxy, method, args) -> {
                    String methodName = method.getName();
                    if ("findById".equals(methodName)) {
                        Long id = (Long) args[0];
                        return Optional.ofNullable(dbSnapshots.get(id));
                    }
                    if ("save".equals(methodName)) {
                        MonthlyDirectorySnapshot s = (MonthlyDirectorySnapshot) args[0];
                        dbSnapshots.put(s.getId(), s);
                        return s;
                    }
                    if ("existsById".equals(methodName)) {
                        Long id = (Long) args[0];
                        return dbSnapshots.containsKey(id);
                    }
                    if ("findAllByOrderByCreatedDateDesc".equals(methodName)) {
                        return new ArrayList<>(dbSnapshots.values());
                    }
                    return null;
                }
        );

        cleanupService = new MonthlyDirectoryCleanupService() {
            @Override
            public java.util.concurrent.CompletableFuture<Void> performBackgroundCleanup(Long snapshotId, String actor) {
                backgroundCleanupCalled.set(true);
                return java.util.concurrent.CompletableFuture.completedFuture(null);
            }
        };

        ReflectionTestUtils.setField(monthlyDirectoryService, "snapshotRepository", snapshotRepository);
        ReflectionTestUtils.setField(monthlyDirectoryService, "cleanupService", cleanupService);
    }

    @Test
    @DisplayName("deleteSnapshotAndSync immediately soft-deletes snapshot and triggers background cleanup")
    public void testSoftDeleteAndBackgroundCleanupTrigger() throws Exception {
        MonthlyDirectorySnapshot snap = new MonthlyDirectorySnapshot();
        snap.setId(101L);
        snap.setDatasetName("July 2026 - Batticaloa Billing");
        snap.setBillingMonth("July 2026");
        snap.setDivision("Batticaloa");
        snap.setStatus("APPROVED");
        snap.setFinalDataJson("[]");
        dbSnapshots.put(101L, snap);

        // Execute soft delete
        monthlyDirectoryService.deleteSnapshotAndSync(101L);

        // Verify status was immediately set to DELETING
        assertEquals("DELETING", snap.getStatus());
        assertTrue(backgroundCleanupCalled.get(), "Background cleanup must be scheduled asynchronously");

        // Verify that listSnapshots immediately excludes DELETING snapshots
        List<Map<String, Object>> snapshots = monthlyDirectoryService.listSnapshots();
        assertTrue(snapshots.isEmpty(), "Soft-deleted snapshots must not appear in directory listings");

        // Verify that listMonths excludes DELETING snapshots
        Map<String, Object> monthsOverview = monthlyDirectoryService.listMonths();
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> months = (List<Map<String, Object>>) monthsOverview.get("months");
        assertNotNull(months);
        Map<String, Object> julyMonth = months.stream()
                .filter(m -> "July 2026".equals(m.get("billingMonth")))
                .findFirst()
                .orElse(null);
        if (julyMonth != null) {
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> divisions = (List<Map<String, Object>>) julyMonth.get("divisions");
            Map<String, Object> batticaloa = divisions.stream()
                    .filter(d -> "Batticaloa".equals(d.get("division")))
                    .findFirst()
                    .orElse(null);
            assertNotNull(batticaloa);
            assertEquals("NOT_UPLOADED", batticaloa.get("status"), "Slot must immediately revert to NOT_UPLOADED");
        }
    }
}

