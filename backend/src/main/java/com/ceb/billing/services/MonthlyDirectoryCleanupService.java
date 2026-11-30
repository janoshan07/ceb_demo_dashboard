package com.ceb.billing.services;

import com.ceb.billing.entities.*;
import com.ceb.billing.repositories.*;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.concurrent.CompletableFuture;

/**
 * Handles asynchronous background cleanup when a Monthly Directory Snapshot is soft-deleted.
 * Decouples heavy operations (cascading deletes, customer fallback rebuilds, and alert resolution)
 * from the user-facing request thread, enabling instantaneous UI responses.
 */
@Service
public class MonthlyDirectoryCleanupService {

    private static final Logger log = LoggerFactory.getLogger(MonthlyDirectoryCleanupService.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Autowired
    private MonthlyDirectorySnapshotRepository snapshotRepository;

    @Autowired
    private BillingRecordRepository billingRecordRepository;

    @Autowired
    private UploadHistoryRepository uploadHistoryRepository;

    @Autowired
    private CustomerRepository customerRepository;

    @Autowired
    private CustomerDirectorySyncService customerDirectorySyncService;

    @Autowired(required = false)
    private MonthlyDirectoryHashService monthlyDirectoryHashService;

    @Autowired(required = false)
    private CustomerHashIndexService customerHashIndexService;

    @Autowired(required = false)
    private ApplicationEventPublisher eventPublisher;

    @Autowired(required = false)
    private AlertService alertService;

    @Autowired(required = false)
    private AlertRepository alertRepository;

    @Autowired(required = false)
    private AuditLogService auditLogService;

    @Autowired(required = false)
    private CostCodeRepository costCodeRepository;

    @Autowired(required = false)
    private ExpenseCodeRepository expenseCodeRepository;

    @Autowired(required = false)
    private NetTypeRepository netTypeRepository;

    /**
     * Executes the heavy cleanup tasks asynchronously in a background worker thread.
     */
    @Async
    public CompletableFuture<Void> performBackgroundCleanup(Long snapshotId, String actor) {
        try {
            executeCleanup(snapshotId, actor);
        } catch (Exception e) {
            log.error("Failed to execute background cleanup for snapshot id: " + snapshotId, e);
        }
        return CompletableFuture.completedFuture(null);
    }

    /**
     * Performs cascading deletes, customer directory fallback synchronization, and alert resolution.
     */
    @Transactional
    public void executeCleanup(Long snapshotId, String actor) throws Exception {
        log.info("Starting background cleanup for monthly directory snapshot id: {}", snapshotId);
        long startMs = System.currentTimeMillis();

        MonthlyDirectorySnapshot snap = snapshotRepository.findById(snapshotId).orElse(null);
        if (snap == null) {
            log.warn("Snapshot id {} already purged or not found; skipping background cleanup.", snapshotId);
            return;
        }

        // 1. Extract customer account numbers
        Set<String> accountNumbers = new HashSet<>();
        if (monthlyDirectoryHashService != null && monthlyDirectoryHashService.isReady()) {
            Map<String, Map<String, Object>> recordsMap = monthlyDirectoryHashService.getRecordsMap(snapshotId);
            if (recordsMap != null && !recordsMap.isEmpty()) {
                accountNumbers.addAll(recordsMap.keySet());
            }
        }
        if (accountNumbers.isEmpty() && snap.getFinalDataJson() != null && !snap.getFinalDataJson().isBlank()) {
            try {
                List<Map<String, Object>> records = MAPPER.readValue(snap.getFinalDataJson(),
                        new TypeReference<List<Map<String, Object>>>() {});
                for (Map<String, Object> r : records) {
                    Object a = r.get("accountNo");
                    if (a != null) {
                        String s = String.valueOf(a).trim();
                        if (!s.isEmpty()) accountNumbers.add(s);
                    }
                }
            } catch (Exception e) {
                log.warn("Could not parse snapshot {} finalDataJson: {}", snapshotId, e.getMessage());
            }
        }

        // 2. Find and delete associated BillingRecords and UploadHistory
        UploadHistory history = findUploadHistoryForSnapshot(snap);
        if (history != null) {
            billingRecordRepository.deleteByUploadHistoryId(history.getId());
            uploadHistoryRepository.delete(history);
            log.debug("Deleted billing records and upload history for upload id: {}", history.getId());
        }

        // 3. Fallback Customer Sync across other approved snapshots
        List<MonthlyDirectorySnapshot> otherApprovedSnaps = snapshotRepository.findByStatusOrderByCreatedDateDesc("APPROVED");
        Map<String, Map<String, Object>> fallbackRecords = new HashMap<>();
        Map<String, String> fallbackDivisions = new HashMap<>();

        if (!accountNumbers.isEmpty()) {
            for (MonthlyDirectorySnapshot otherSnap : otherApprovedSnaps) {
                if (otherSnap.getId().equals(snapshotId)) continue;
                if ("DELETING".equalsIgnoreCase(otherSnap.getStatus()) || "DELETED".equalsIgnoreCase(otherSnap.getStatus())) continue;

                Long otherId = otherSnap.getId();
                String otherDivision = otherSnap.getDivision();

                Map<String, Map<String, Object>> otherAccMap = monthlyDirectoryHashService != null && monthlyDirectoryHashService.isReady()
                        ? monthlyDirectoryHashService.getRecordsMap(otherId) : null;

                if (otherAccMap != null) {
                    for (String accNo : accountNumbers) {
                        if (!fallbackRecords.containsKey(accNo) && otherAccMap.containsKey(accNo)) {
                            fallbackRecords.put(accNo, otherAccMap.get(accNo));
                            fallbackDivisions.put(accNo, otherDivision);
                        }
                    }
                } else if (otherSnap.getFinalDataJson() != null && !otherSnap.getFinalDataJson().isBlank()) {
                    try {
                        List<Map<String, Object>> otherRecs = MAPPER.readValue(otherSnap.getFinalDataJson(),
                                new TypeReference<List<Map<String, Object>>>() {});
                        for (Map<String, Object> r : otherRecs) {
                            String acc = r.get("accountNo") != null ? String.valueOf(r.get("accountNo")).trim() : "";
                            if (accountNumbers.contains(acc) && !fallbackRecords.containsKey(acc)) {
                                fallbackRecords.put(acc, r);
                                fallbackDivisions.put(acc, otherDivision);
                            }
                        }
                    } catch (Exception ignored) {}
                }

                if (fallbackRecords.size() == accountNumbers.size()) {
                    break;
                }
            }
        }

        // 4. Pre-load reference tables once into HashMaps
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
        if (!accountNumbers.isEmpty()) {
            customerRepository.findAllById(accountNumbers).forEach(c -> {
                if (c.getAccountNo() != null) customerHash.put(c.getAccountNo().trim(), c);
            });
        }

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

        // 5. Optimized Alert Resolution:
        // Pre-compute the set of active accounts from other approved snapshots once instead of per-account
        if (alertService != null && alertRepository != null && !noFallbackAccounts.isEmpty()) {
            Set<String> stillActiveAccounts = alertService.getApprovedSnapshotAccountNumbers();
            for (String noFallAcc : noFallbackAccounts) {
                if (!stillActiveAccounts.contains(noFallAcc)) {
                    List<Alert> unread = alertRepository.findByAccountNoAndStatus(noFallAcc, "UNREAD");
                    if (!unread.isEmpty()) {
                        for (Alert a : unread) a.setStatus("RESOLVED");
                        alertRepository.saveAll(unread);
                    }
                }
            }
        }

        // 6. Permanently delete the snapshot entity from database
        snapshotRepository.deleteById(snapshotId);

        // 7. Invalidate caches and publish event
        AlertService.clearOrphanCountCache();
        com.ceb.billing.controllers.DashboardController.invalidateCache();

        if (eventPublisher != null) {
            eventPublisher.publishEvent(new com.ceb.billing.events.CustomerDirectoryChangedEvent());
        }

        if (auditLogService != null) {
            auditLogService.log("MONTHLY_DIRECTORY_CLEANUP_COMPLETED",
                    String.format("Background cleanup completed for snapshot ID: %d by %s in %dms",
                            snapshotId, (actor != null ? actor : "System"), (System.currentTimeMillis() - startMs)));
        }

        log.info("Background cleanup for snapshot id {} completed in {}ms", snapshotId, (System.currentTimeMillis() - startMs));
    }

    private UploadHistory findUploadHistoryForSnapshot(MonthlyDirectorySnapshot snap) {
        if (snap.getSessionId() == null) return null;
        String sessionStr = "Session " + snap.getSessionId();
        try {
            List<UploadHistory> list = uploadHistoryRepository.findByFilenameContaining(sessionStr);
            if (list != null && !list.isEmpty()) {
                return list.get(0);
            }
        } catch (Exception e) {
            log.warn("Fast UploadHistory lookup failed, falling back: {}", e.getMessage());
        }
        return null;
    }
}

