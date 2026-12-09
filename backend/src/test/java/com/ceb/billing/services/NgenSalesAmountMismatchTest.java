package com.ceb.billing.services;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.lang.reflect.Method;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

public class NgenSalesAmountMismatchTest {

    @Test
    public void testDetectNgenColumns_MapsKwhSalesToSalesAmount() throws Exception {
        MultiFileImportService service = new MultiFileImportService();
        PreviewService previewService = new PreviewService();

        // Inject previewService into multiFileImportService via reflection
        java.lang.reflect.Field pf = MultiFileImportService.class.getDeclaredField("previewService");
        pf.setAccessible(true);
        pf.set(service, previewService);

        try (Workbook wb = new XSSFWorkbook()) {
            Sheet sheet = wb.createSheet("NGEN");
            Row header = sheet.createRow(0);
            String[] headers = {
                "Account No", "Net Type", "kWh Import", "kWh Export", "kWh Sales",
                "Unit Rate", "Retention Money", "Bill Set Off", "Payment Settled", "Outstanding Balance"
            };
            for (int i = 0; i < headers.length; i++) {
                header.createCell(i).setCellValue(headers[i]);
            }

            Method m = MultiFileImportService.class.getDeclaredMethod("detectNgenColumns", Sheet.class, int.class);
            m.setAccessible(true);
            @SuppressWarnings("unchecked")
            Map<String, Integer> cols = (Map<String, Integer>) m.invoke(service, sheet, 0);

            // "kWh Sales" must map to kwhSalesAmount (index 4)
            assertEquals(4, cols.get("kwhSalesAmount"));
            assertNull(cols.get("kwhUnitSales"));
        }
    }

    @Test
    public void testRevalidateMergedRow_HealsMismatchAndRecalculatesUnits() throws Exception {
        MultiFileImportService service = new MultiFileImportService();

        Map<String, Object> row = new LinkedHashMap<>();
        row.put("accountNo", "6920136201");
        row.put("kwhImport", 375.0);
        row.put("kwhExport", 3018.0);
        row.put("kwhSales", 97791.0); // Mistakenly set to rupee amount during initial import
        row.put("salesAmount", 0.0);   // Mistakenly defaulted to 0.0
        row.put("ngenUnitRate", 37.0);
        row.put("ngenNetType", "ACCOUNTING");
        row.put("hasCeb", true);
        row.put("hasNgen", true);
        row.put("hasNpay", true);
        row.put("prevReadingDate", "2026-06-08");
        row.put("currReadingDate", "2026-07-09");
        row.put("cebName", "S. AKILAN");
        row.put("npayName", "S. AKILAN");
        row.put("npayNetType", "ACCOUNTING");
        row.put("npayEnergyPurchase", 97791.0);
        row.put("npayBillSetOff", 0.0);
        row.put("npayRetentionMoney", 0.0);
        row.put("npayPayment", 97791.0);
        row.put("paymentSettled", 97791.0);
        row.put("billSetOff", 0.0);
        row.put("retentionMoney", 0.0);

        Method m = MultiFileImportService.class.getDeclaredMethod("revalidateMergedRow", Map.class);
        m.setAccessible(true);
        m.invoke(service, row);

        // Sales amount must be recovered to 97791.0
        assertEquals(97791.0, (Double) row.get("salesAmount"), 1e-4);

        // Unit sales must be recalculated to net export: 3018 - 375 = 2643
        assertEquals(2643.0, (Double) row.get("kwhSales"), 1e-4);

        // Energy purchase must match without mismatch flag
        @SuppressWarnings("unchecked")
        Map<String, Object> mergedEnergyPurchase = (Map<String, Object>) row.get("mergedEnergyPurchase");
        assertNotNull(mergedEnergyPurchase);
        assertFalse((Boolean) mergedEnergyPurchase.get("mismatch"));
        assertEquals("BOTH", mergedEnergyPurchase.get("source"));
        assertEquals(97791.0, (Double) mergedEnergyPurchase.get("display"), 1e-4);

        // Status must be VALID and no warnings
        @SuppressWarnings("unchecked")
        List<String> warnings = (List<String>) row.get("warnings");
        assertTrue(warnings.isEmpty(), "Expected 0 warnings, found: " + warnings);
        assertEquals("VALID", row.get("status"));
    }

    @Test
    @SuppressWarnings("unchecked")
    public void testPreviewNgen_FixesWrongOrMissingUnitRateWhenKwhUnitSalesIsZero() throws Exception {
        MultiFileImportService service = new MultiFileImportService();
        PreviewService previewService = new PreviewService();

        java.lang.reflect.Field pf = MultiFileImportService.class.getDeclaredField("previewService");
        pf.setAccessible(true);
        pf.set(service, previewService);

        byte[] xlsxBytes;
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("NGEN");
            Row header = sheet.createRow(0);
            String[] headers = {
                "Account No", "Net Type", "kWh Import", "kWh Export", "kWh Unit Sales",
                "Unit Rate", "Retention Money", "Bill Outstanding Set Off",
                "kWh Unit Sales Amount", "Payment Settled", "Outstanding Balance", "Area Code"
            };
            for (int i = 0; i < headers.length; i++) {
                header.createCell(i).setCellValue(headers[i]);
            }

            // 1. ACCOUNTING row with kWh Unit Sales = 0 and wrong Unit Rate = 80.00 -> should resolve 7211.88 / (655 - 421) = 30.82
            Row r1 = sheet.createRow(1);
            r1.createCell(0).setCellValue("3200006009");
            r1.createCell(1).setCellValue("ACCOUNTING");
            r1.createCell(2).setCellValue(421);
            r1.createCell(3).setCellValue(655);
            r1.createCell(4).setCellValue(0);
            r1.createCell(5).setCellValue(80.0);
            r1.createCell(6).setCellValue(144.24);
            r1.createCell(7).setCellValue(226.29);
            r1.createCell(8).setCellValue(7211.88);
            r1.createCell(9).setCellValue(6985.59);
            r1.createCell(10).setCellValue(0.0);
            r1.createCell(11).setCellValue(80);

            // 2. ACCOUNTING row with Unit Rate = 0 and kWh Unit Sales = 0, unmapped column = 80 -> should derive 37.00 (11581 / 313)
            Row r2 = sheet.createRow(2);
            r2.createCell(0).setCellValue("3201053201");
            r2.createCell(1).setCellValue("ACCOUNTING");
            r2.createCell(2).setCellValue(162);
            r2.createCell(3).setCellValue(475);
            r2.createCell(4).setCellValue(0);
            r2.createCell(5).setCellValue(0.0);
            r2.createCell(6).setCellValue(0.0);
            r2.createCell(7).setCellValue(82.05);
            r2.createCell(8).setCellValue(11581.0);
            r2.createCell(9).setCellValue(11498.95);
            r2.createCell(10).setCellValue(0.0);
            r2.createCell(11).setCellValue(80);

            // 3. NET PLUS row -> must preserve 22.00 (668 * 22 = 14696)
            Row r3 = sheet.createRow(3);
            r3.createCell(0).setCellValue("3200250003");
            r3.createCell(1).setCellValue("NET PLUS");
            r3.createCell(2).setCellValue(160);
            r3.createCell(3).setCellValue(668);
            r3.createCell(4).setCellValue(0);
            r3.createCell(5).setCellValue(22.0);
            r3.createCell(6).setCellValue(0.0);
            r3.createCell(7).setCellValue(0.0);
            r3.createCell(8).setCellValue(14696.0);
            r3.createCell(9).setCellValue(14696.0);
            r3.createCell(10).setCellValue(0.0);
            r3.createCell(11).setCellValue(80);

            // 4. Net import row with Sales Amount = 0 -> must preserve valid Excel Unit Rate 37.00
            Row r4 = sheet.createRow(4);
            r4.createCell(0).setCellValue("3200999999");
            r4.createCell(1).setCellValue("ACCOUNTING");
            r4.createCell(2).setCellValue(500);
            r4.createCell(3).setCellValue(300);
            r4.createCell(4).setCellValue(0);
            r4.createCell(5).setCellValue(37.0);
            r4.createCell(6).setCellValue(0.0);
            r4.createCell(7).setCellValue(0.0);
            r4.createCell(8).setCellValue(0.0);
            r4.createCell(9).setCellValue(0.0);
            r4.createCell(10).setCellValue(0.0);
            r4.createCell(11).setCellValue(80);

            wb.write(bos);
            xlsxBytes = bos.toByteArray();
        }

        Map<String, Object> preview = service.previewNgen(xlsxBytes, "Batti NGEN.xlsx", null);
        List<Map<String, Object>> rows = (List<Map<String, Object>>) preview.get("rows");
        assertEquals(4, rows.size());

        assertEquals(30.82, ((Number) rows.get(0).get("ngenUnitRate")).doubleValue(), 1e-4);
        assertEquals(37.00, ((Number) rows.get(1).get("ngenUnitRate")).doubleValue(), 1e-4);
        assertEquals(22.00, ((Number) rows.get(2).get("ngenUnitRate")).doubleValue(), 1e-4);
        assertEquals(37.00, ((Number) rows.get(3).get("ngenUnitRate")).doubleValue(), 1e-4);
    }
}

