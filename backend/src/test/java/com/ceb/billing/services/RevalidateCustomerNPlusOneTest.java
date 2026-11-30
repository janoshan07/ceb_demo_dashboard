package com.ceb.billing.services;

import com.ceb.billing.entities.CostCode;
import com.ceb.billing.entities.Customer;
import com.ceb.billing.entities.ExpenseCode;
import com.ceb.billing.entities.NetType;
import com.ceb.billing.repositories.NetTypeRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Proxy;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class RevalidateCustomerNPlusOneTest {

    private ExcelValidationService excelValidationService;
    private AtomicInteger queryCount;

    @BeforeEach
    void setUp() {
        excelValidationService = new ExcelValidationService();
        queryCount = new AtomicInteger(0);

        NetTypeRepository netTypeRepo = (NetTypeRepository) Proxy.newProxyInstance(
                NetTypeRepository.class.getClassLoader(),
                new Class<?>[]{NetTypeRepository.class},
                (proxy, method, args) -> {
                    if ("findByName".equals(method.getName())) {
                        queryCount.incrementAndGet();
                        String name = (String) args[0];
                        if ("Net Accounting".equalsIgnoreCase(name)) {
                            return Optional.of(new NetType("Net Accounting"));
                        }
                        return Optional.empty();
                    }
                    return null;
                }
        );

        ReflectionTestUtils.setField(excelValidationService, "netTypeRepository", netTypeRepo);
    }

    private Customer createValidCustomer(String solarType) {
        Customer c = new Customer();
        c.setAccountNo("1234567890");
        c.setCustomerName("Test Customer");
        c.setCustomerAddress("123 Test Street");
        c.setMobileNo("0771234567");
        c.setBankCode("BOC");
        c.setBranchCode("001");
        c.setBankAccountNo("987654321");
        c.setSolarType(solarType);
        c.setTariffType("Fix");
        c.setCostCode(new CostCode("CC01", "Region"));
        c.setExpenseCode(new ExpenseCode("EXP01", "L5001", "Fixed Net Accounting"));
        return c;
    }

    @Test
    void testRevalidateCustomerWithSet_DoesNotQueryDatabase() {
        Customer customer = createValidCustomer("Net Accounting");

        Set<String> validNetTypeNames = new HashSet<>();
        validNetTypeNames.add("Net Accounting");
        validNetTypeNames.add("NET ACCOUNTING");

        excelValidationService.revalidateCustomer(customer, validNetTypeNames);

        // Verify repository was NEVER called (N+1 query avoided: queryCount == 0)
        assertEquals(0, queryCount.get());
        assertEquals("VALID", customer.getValidationStatus());
        assertNull(customer.getValidationErrors());
    }

    @Test
    void testRevalidateCustomerWithSet_InvalidNetTypeFails() {
        Customer customer = createValidCustomer("Unknown Type");

        Set<String> validNetTypeNames = new HashSet<>();
        validNetTypeNames.add("Net Accounting");
        validNetTypeNames.add("Net Metering");

        excelValidationService.revalidateCustomer(customer, validNetTypeNames);

        assertEquals(0, queryCount.get());
        assertEquals("ERROR", customer.getValidationStatus());
        assertNotNull(customer.getValidationErrors());
        assertTrue(customer.getValidationErrors().contains("Unrecognized net type/solar type: 'Unknown Type'"));
    }

    @Test
    void testOriginalRevalidateCustomer_StillQueriesDatabase() {
        Customer customer = createValidCustomer("Net Accounting");

        excelValidationService.revalidateCustomer(customer);

        // Original method MUST query the database
        assertEquals(1, queryCount.get());
        assertEquals("VALID", customer.getValidationStatus());
        assertNull(customer.getValidationErrors());
    }
}
