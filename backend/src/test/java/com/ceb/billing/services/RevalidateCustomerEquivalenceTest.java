package com.ceb.billing.services;

import com.ceb.billing.entities.CostCode;
import com.ceb.billing.entities.Customer;
import com.ceb.billing.entities.ExpenseCode;
import com.ceb.billing.entities.NetType;
import com.ceb.billing.repositories.NetTypeRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Proxy;
import java.util.*;

import static org.junit.jupiter.api.Assertions.assertEquals;

class RevalidateCustomerEquivalenceTest {

    private ExcelValidationService excelValidationService;
    private Set<String> validNetTypeNames;

    @BeforeEach
    void setUp() {
        excelValidationService = new ExcelValidationService();

        // Standard net types seeded in CEB system
        Map<String, NetType> dbNetTypes = new HashMap<>();
        for (String name : List.of("Net Metering", "Net Accounting", "Net Plus", "Net Plus Plus")) {
            dbNetTypes.put(name.toLowerCase(), new NetType(name));
        }

        NetTypeRepository netTypeRepo = (NetTypeRepository) Proxy.newProxyInstance(
                NetTypeRepository.class.getClassLoader(),
                new Class<?>[]{NetTypeRepository.class},
                (proxy, method, args) -> {
                    if ("findByName".equals(method.getName())) {
                        String query = (String) args[0];
                        if (query != null && dbNetTypes.containsKey(query.toLowerCase())) {
                            return Optional.of(dbNetTypes.get(query.toLowerCase()));
                        }
                        return Optional.empty();
                    }
                    return null;
                }
        );

        ReflectionTestUtils.setField(excelValidationService, "netTypeRepository", netTypeRepo);

        validNetTypeNames = new HashSet<>();
        for (String name : List.of("Net Metering", "Net Accounting", "Net Plus", "Net Plus Plus")) {
            validNetTypeNames.add(name);
            validNetTypeNames.add(name.toUpperCase());
            validNetTypeNames.add(name.toLowerCase());
        }
    }

    private Customer cloneCustomer(Customer src) {
        Customer c = new Customer();
        c.setAccountNo(src.getAccountNo());
        c.setCustomerName(src.getCustomerName());
        c.setCustomerAddress(src.getCustomerAddress());
        c.setMobileNo(src.getMobileNo());
        c.setBankCode(src.getBankCode());
        c.setBranchCode(src.getBranchCode());
        c.setBankAccountNo(src.getBankAccountNo());
        c.setSolarType(src.getSolarType());
        c.setTariffType(src.getTariffType());
        c.setUnitRate(src.getUnitRate());
        c.setRefNo(src.getRefNo());
        c.setCostCode(src.getCostCode());
        c.setExpenseCode(src.getExpenseCode());
        c.setNetType(src.getNetType());
        c.setDirectoryJson(src.getDirectoryJson());
        c.setValidationStatus(src.getValidationStatus());
        c.setValidationErrors(src.getValidationErrors());
        return c;
    }

    private void assertIdenticalValidation(Customer sample) {
        Customer c1 = cloneCustomer(sample);
        Customer c2 = cloneCustomer(sample);

        excelValidationService.revalidateCustomer(c1);
        excelValidationService.revalidateCustomer(c2, validNetTypeNames);

        assertEquals(c1.getValidationStatus(), c2.getValidationStatus(),
                "validationStatus mismatch for account " + sample.getAccountNo());
        assertEquals(c1.getValidationErrors(), c2.getValidationErrors(),
                "validationErrors mismatch for account " + sample.getAccountNo());
        assertEquals(c1.getDirectoryJson(), c2.getDirectoryJson(),
                "directoryJson mismatch for account " + sample.getAccountNo());
    }

    private Customer baseValidCustomer() {
        Customer c = new Customer();
        c.setAccountNo("1000000001");
        c.setCustomerName("Sunil Perera");
        c.setCustomerAddress("No 45, Temple Road, Colombo");
        c.setMobileNo("0771234567");
        c.setBankCode("BOC");
        c.setBranchCode("001");
        c.setBankAccountNo("123456789");
        c.setSolarType("Net Accounting");
        c.setTariffType("Fix");
        c.setUnitRate(22.0);
        c.setCostCode(new CostCode("CC01", "Colombo South"));
        c.setExpenseCode(new ExpenseCode("EXP01", "L5001", "Fixed Net Accounting"));
        return c;
    }

    @Test
    @DisplayName("Sample 1: Fully Valid Customers across different solar types")
    void testValidCustomers() {
        // Net Accounting + Fix -> L5001
        Customer c1 = baseValidCustomer();
        assertIdenticalValidation(c1);

        // Net Plus + Fix -> L5002
        Customer c2 = baseValidCustomer();
        c2.setSolarType("Net Plus");
        c2.setExpenseCode(new ExpenseCode("EXP02", "L5002", "Fixed Net Plus"));
        assertIdenticalValidation(c2);

        // Net Plus Plus + Fix -> L5005
        Customer c3 = baseValidCustomer();
        c3.setSolarType("Net Plus Plus");
        c3.setExpenseCode(new ExpenseCode("EXP03", "L5005", "Fixed Net Plus Plus"));
        assertIdenticalValidation(c3);

        // Variable tariff -> L5006
        Customer c4 = baseValidCustomer();
        c4.setTariffType("Variable");
        c4.setExpenseCode(new ExpenseCode("EXP04", "L5006", "Variable Net Accounting"));
        assertIdenticalValidation(c4);
    }

    @Test
    @DisplayName("Sample 2: Missing Required Fields")
    void testMissingFields() {
        // Missing name
        Customer cName = baseValidCustomer();
        cName.setCustomerName("");
        assertIdenticalValidation(cName);

        // Missing address
        Customer cAddr = baseValidCustomer();
        cAddr.setCustomerAddress(null);
        assertIdenticalValidation(cAddr);

        // Missing mobile
        Customer cMob = baseValidCustomer();
        cMob.setMobileNo("  ");
        assertIdenticalValidation(cMob);

        // Missing bank code
        Customer cBank = baseValidCustomer();
        cBank.setBankCode(null);
        assertIdenticalValidation(cBank);

        // Missing branch code
        Customer cBranch = baseValidCustomer();
        cBranch.setBranchCode("");
        assertIdenticalValidation(cBranch);

        // Missing account no
        Customer cAcc = baseValidCustomer();
        cAcc.setBankAccountNo(null);
        assertIdenticalValidation(cAcc);

        // Missing Cost Code
        Customer cCost = baseValidCustomer();
        cCost.setCostCode(null);
        assertIdenticalValidation(cCost);

        // Missing Expense Code
        Customer cExp = baseValidCustomer();
        cExp.setExpenseCode(null);
        assertIdenticalValidation(cExp);

        // Mismatched Expense Code (expected L5001, got L5006)
        Customer cExpMismatch = baseValidCustomer();
        cExpMismatch.setExpenseCode(new ExpenseCode("EXP99", "L5006", "Wrong"));
        assertIdenticalValidation(cExpMismatch);

        // Multiple missing fields at once
        Customer cMulti = new Customer();
        cMulti.setAccountNo("1000000099");
        assertIdenticalValidation(cMulti);
    }

    @Test
    @DisplayName("Sample 3: Bad Net Types and Invalid Bank Codes")
    void testBadNetTypeAndBank() {
        // Unknown Net Type
        Customer cBadNet = baseValidCustomer();
        cBadNet.setSolarType("Hydro Solar Hybrid");
        assertIdenticalValidation(cBadNet);

        // Null Net Type
        Customer cNullNet = baseValidCustomer();
        cNullNet.setSolarType(null);
        assertIdenticalValidation(cNullNet);

        // Unrecognized Bank Code
        Customer cBadBank = baseValidCustomer();
        cBadBank.setBankCode("XYZBANK");
        assertIdenticalValidation(cBadBank);

        // Numeric 4-digit bank code (accepted as valid format)
        Customer cNumBank = baseValidCustomer();
        cNumBank.setBankCode("7010");
        assertIdenticalValidation(cNumBank);
    }

    @Test
    @DisplayName("Sample 4: directoryJson Mismatch Cases (Resolved and Unresolved)")
    void testDirectoryJsonMismatchCases() {
        // Case A: Name mismatch resolved (CustomerName matches npayName)
        Customer cNameResolved = baseValidCustomer();
        cNameResolved.setCustomerName("Sunil Perera");
        cNameResolved.setDirectoryJson("{\"nameMatch\":\"MISMATCH\",\"npayName\":\"Sunil Perera\",\"status\":\"WARNING\"}");
        assertIdenticalValidation(cNameResolved);

        // Case B: Name mismatch unresolved (CustomerName does NOT match npayName)
        Customer cNameUnresolved = baseValidCustomer();
        cNameUnresolved.setCustomerName("Sunil Perera");
        cNameUnresolved.setDirectoryJson("{\"nameMatch\":\"MISMATCH\",\"npayName\":\"Kamal Silva\",\"status\":\"WARNING\"}");
        assertIdenticalValidation(cNameUnresolved);

        // Case C: Unit rate mismatch resolved (unitRate matches ngenUnitRate)
        Customer cRateResolved = baseValidCustomer();
        cRateResolved.setUnitRate(22.0);
        cRateResolved.setDirectoryJson("{\"unitRateMatch\":\"MISMATCH\",\"ngenUnitRate\":22.0,\"status\":\"WARNING\"}");
        assertIdenticalValidation(cRateResolved);

        // Case D: Unit rate mismatch unresolved
        Customer cRateUnresolved = baseValidCustomer();
        cRateUnresolved.setUnitRate(22.0);
        cRateUnresolved.setDirectoryJson("{\"unitRateMatch\":\"MISMATCH\",\"ngenUnitRate\":34.5,\"status\":\"WARNING\"}");
        assertIdenticalValidation(cRateUnresolved);

        // Case E: Net Type mismatch resolved (solarType matches mainNetType after normalization)
        Customer cNetResolved = baseValidCustomer();
        cNetResolved.setSolarType("net accounting"); // normalizes to "Net Accounting"
        cNetResolved.setDirectoryJson("{\"netTypeMatch\":\"MISMATCH\",\"mainNetType\":\"Net Accounting\",\"status\":\"WARNING\"}");
        assertIdenticalValidation(cNetResolved);

        // Case F: Net Type mismatch unresolved
        Customer cNetUnresolved = baseValidCustomer();
        cNetUnresolved.setSolarType("Net Accounting");
        cNetUnresolved.setDirectoryJson("{\"netTypeMatch\":\"MISMATCH\",\"mainNetType\":\"Net Plus\",\"status\":\"WARNING\"}");
        assertIdenticalValidation(cNetUnresolved);

        // Case G: All mismatches resolved simultaneously, status updates to VALID
        Customer cAllResolved = baseValidCustomer();
        cAllResolved.setCustomerName("Sunil Perera");
        cAllResolved.setUnitRate(22.0);
        cAllResolved.setSolarType("Net Accounting");
        cAllResolved.setDirectoryJson("{"
                + "\"nameMatch\":\"MISMATCH\",\"npayName\":\"Sunil Perera\","
                + "\"unitRateMatch\":\"MISMATCH\",\"ngenUnitRate\":22.0,"
                + "\"netTypeMatch\":\"MISMATCH\",\"mainNetType\":\"Net Accounting\","
                + "\"status\":\"WARNING\"}");
        assertIdenticalValidation(cAllResolved);

        // Case H: Duplicate or MultiPayment preservation in directoryJson
        Customer cDup = baseValidCustomer();
        cDup.setDirectoryJson("{\"nameMatch\":\"MISMATCH\",\"npayName\":\"Sunil Perera\",\"isDuplicateEntry\":true,\"status\":\"DUPLICATE\"}");
        assertIdenticalValidation(cDup);
    }
}

