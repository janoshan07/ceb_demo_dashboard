import React, { useState, useEffect, useRef } from 'react';
import { 
  CheckCircle2, 
  Lock, 
  Printer, 
  Download, 
  RefreshCw, 
  Search, 
  FileSpreadsheet, 
  Building, 
  Calendar, 
  DollarSign, 
  FileText,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight
} from 'lucide-react';
import ModernSelect from './ModernSelect';

const PaymentReadyReportView = ({ authFetch, showToast }) => {
  // Filter States
  const [billingMonth, setBillingMonth] = useState('July 2026');
  const [availableMonths, setAvailableMonths] = useState(['July 2026', 'August 2026']);
  const [division, setDivision] = useState('ALL');
  const [accountNo, setAccountNo] = useState('');
  const [customerName, setCustomerName] = useState('');

  // Data States
  const [loading, setLoading] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [reportData, setReportData] = useState({
    summary: {
      reportTitle: 'SLIP TRANSACTION LISTING - PAYMENT OF NET ACCOUNTING / NET PLUS / NET PLUS PLUS',
      selectedBillingMonth: 'JULY 2026',
      selectedDivision: 'ALL DIVISIONS',
      costCentre: 'EASTERN PROVINCE / ALL DIVISIONS',
      paymentDate: new Date().toISOString().split('T')[0].replace(/-/g, '.'),
      totalPaymentReadyCustomers: 0,
      totalAmountSum: 0.0,
      totalBillSetOffSum: 0.0,
      totalStampDutySum: 0.0,
      totalAmountPayableSum: 0.0,
      reportGeneratedDate: ''
    },
    records: []
  });

  const divisionsList = ['ALL', 'Ampara', 'Batticaloa', 'Kalmunai', 'Trincomalee', 'Valaichenai'];

  // Fetch available billing months on mount
  useEffect(() => {
    const fetchMonths = async () => {
      try {
        const res = await authFetch('/api/officer/reports/payment-ready/months');
        if (res.ok) {
          const months = await res.json();
          if (Array.isArray(months) && months.length > 0) {
            setAvailableMonths(months);
            // Default to July 2026 if present, else first month
            if (months.includes('July 2026')) {
              setBillingMonth('July 2026');
            } else {
              setBillingMonth(months[0]);
            }
          }
        }
      } catch (err) {
        console.error('Failed to fetch billing months:', err);
      }
    };
    fetchMonths();
  }, []);

  // Fetch Payment Ready Data
  const fetchReport = async () => {
    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (billingMonth) params.append('billingMonth', billingMonth);
      if (division) params.append('division', division);
      if (accountNo.trim()) params.append('accountNo', accountNo.trim());
      if (customerName.trim()) params.append('customerName', customerName.trim());

      const res = await authFetch(`/api/officer/reports/payment-ready?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.records)) {
          data.records = data.records.map(rec => {
            const exp = rec.exportUnits !== undefined && rec.exportUnits !== null ? Number(rec.exportUnits) : 0;
            const imp = rec.importUnits !== undefined && rec.importUnits !== null ? Number(rec.importUnits) : 0;
            const calculatedNet = exp - imp;
            return {
              ...rec,
              netUnits: (rec.exportUnits !== undefined && rec.importUnits !== undefined) ? calculatedNet : (rec.netUnits ?? calculatedNet)
            };
          });
        }
        setReportData(data);
      } else {
        const errJson = await res.json();
        throw new Error(errJson.message || 'Failed to fetch payment ready report.');
      }
    } catch (err) {
      setError(err.message || 'Failed to generate Payment Ready Report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
    fetchReport();
  }, [billingMonth, division]);

  // Format currency with two decimal places
  const formatAmount = (val) => {
    if (val === null || val === undefined || val === '') return '-';
    const num = Number(val);
    if (isNaN(num)) return '-';
    if (num === 0) return '-';
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  const formatAlwaysNumber = (val) => {
    if (val === null || val === undefined) return '0.00';
    const num = Number(val);
    return isNaN(num) ? '0.00' : num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  // Export Excel directly from backend Apache POI endpoint
  const handleExportExcel = async () => {
    try {
      setExportingExcel(true);
      const params = new URLSearchParams();
      if (billingMonth) params.append('billingMonth', billingMonth);
      if (division) params.append('division', division);
      if (accountNo.trim()) params.append('accountNo', accountNo.trim());
      if (customerName.trim()) params.append('customerName', customerName.trim());

      const res = await authFetch(`/api/officer/reports/payment-ready/excel?${params.toString()}`);
      if (!res.ok) {
        throw new Error('Backend failed to generate Excel file');
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const bMonthName = billingMonth ? billingMonth.replace(/\s+/g, '_') : 'ALL';
      const divName = division ? division.replace(/\s+/g, '_') : 'ALL';
      a.download = `Payment_Ready_Report_${bMonthName}_${divName}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      if (showToast) showToast('Payment Ready Report exported to Excel successfully!', 'success');
    } catch (err) {
      console.error('Excel Export Error:', err);
      if (showToast) showToast('Failed to export Excel report. Please retry.', 'error');
    } finally {
      setExportingExcel(false);
    }
  };

  // Lifecycle listener for print dialog
  useEffect(() => {
    const handleBeforePrint = () => setIsPrinting(true);
    const handleAfterPrint = () => setIsPrinting(false);

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);

  const handlePrint = () => {
    if (isPrinting) return; // Prevent multiple simultaneous export requests
    if (records.length === 0) {
      if (showToast) showToast('No records available to export.', 'warning');
      return;
    }
    
    setIsPrinting(true);
    
    // Large report handling notification
    if (records.length > 500 && showToast) {
      showToast(`Preparing PDF document for ${records.length} records. Please wait...`, 'info');
    }

    // Allow React state to flush and display the loading UI before synchronous print blocking
    setTimeout(() => {
      try {
        window.print();
      } catch (err) {
        console.error('Print dialog failed:', err);
        if (showToast) showToast('Failed to open PDF print preview. Please retry.', 'error');
        setIsPrinting(false);
      } finally {
        // Fallback release after timeout in case afterprint does not trigger
        setTimeout(() => setIsPrinting(false), 800);
      }
    }, 250);
  };

  const summary = reportData.summary || {};
  const records = reportData.records || [];

  // Pagination computations for optimal rendering performance
  const totalRows = records.length;
  const isAll = pageSize === 'ALL';
  const effectivePageSize = isAll ? Math.max(1, totalRows) : Number(pageSize);
  const totalPages = Math.max(1, Math.ceil(totalRows / effectivePageSize));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const displayedRecords = isAll || isPrinting
    ? records
    : records.slice((validCurrentPage - 1) * effectivePageSize, validCurrentPage * effectivePageSize);

  const startIndex = totalRows === 0 ? 0 : (validCurrentPage - 1) * effectivePageSize + 1;
  const endIndex = isAll ? totalRows : Math.min(validCurrentPage * effectivePageSize, totalRows);

  return (
    <div className="payment-ready-container animate-fade-in" style={{ minWidth: 0, width: '100%', maxWidth: '100%', flex: 1, display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
      <style>{`
        /* Landscape Print Rules */
        @media print {
          @page {
            size: landscape;
            margin: 8mm;
          }
          body {
            background-color: #ffffff !important;
            color: #000000 !important;
            font-family: Arial, sans-serif !important;
          }
          .no-print, .back-btn, .reports-sidebar, .reports-filters-card, header, nav, .page-header {
            display: none !important;
          }
          .main-content, .page-wrapper, .payment-ready-container {
            padding: 0 !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
          }
          .slip-wrapper {
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          .slip-table {
            font-size: 9px !important;
            border-collapse: collapse !important;
            width: 100% !important;
          }
          .slip-table th {
            background-color: #FADBD8 !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            border: 1px solid #777 !important;
            padding: 3px 2px !important;
          }
          .slip-table td {
            border: 1px solid #777 !important;
            padding: 2px 3px !important;
            color: #000000 !important;
          }
          .pay-slip-box {
            border: 1px solid #e57373 !important;
            background: #FDEDEC !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }

        .payment-ready-container,
        .payment-ready-container > div {
          min-width: 0;
          box-sizing: border-box;
        }

        .payment-ready-filter-grid {
          margin-top: 1rem;
          padding-top: 1rem;
          border-top: 1px solid #F1F5F9;
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
          gap: 0.75rem;
          align-items: flex-end;
        }

        .payment-ready-filter-grid > div {
          min-width: 0;
        }

        .pr-filter-input {
          width: 100%;
          height: 38px;
          font-size: 0.82rem;
          font-weight: 500;
          padding-left: 2.15rem;
          padding-right: 0.75rem;
          border-radius: 10px;
          border: 1px solid #E2E8F0;
          background-color: #F8FAFC;
          color: #0F172A;
          outline: none;
          box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
          transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .pr-filter-input:hover {
          background-color: #FFFFFF;
          border-color: #CBD5E1;
        }

        .pr-filter-input:focus {
          background-color: #FFFFFF;
          border-color: #2563EB;
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
        }

        .payment-ready-kpi-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
          gap: 1rem;
          margin-bottom: 1.15rem;
          width: 100%;
          min-width: 0;
        }

        .payment-ready-kpi-card {
          background: #ffffff;
          border: 1px solid rgba(226, 232, 240, 0.75);
          border-radius: 20px;
          padding: 1.15rem 1.25rem;
          box-shadow: 0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02);
          transition: all 0.2s ease;
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 0.75rem;
          min-width: 0;
          box-sizing: border-box;
        }

        .payment-ready-kpi-card > div:first-child {
          min-width: 0;
        }

        .slip-table-container {
          width: 100%;
          max-width: 100%;
          overflow-x: auto;
          background: #ffffff;
          border-radius: 6px;
          border: 1px solid #e2e8f0;
        }

        .slip-table {
          width: 100%;
          border-collapse: collapse;
          font-family: Arial, -apple-system, BlinkMacSystemFont, sans-serif;
          font-size: 10.25px;
          color: #1a202c;
          font-variant-numeric: tabular-nums;
        }

        .slip-table th, .slip-table td {
          border: 1px solid #cbd5e1;
          padding: 4px 4px;
        }

        .slip-table td.cell-center,
        .slip-table td.cell-right,
        .slip-table td.exp-code-cell {
          white-space: nowrap;
        }

        .slip-table thead th {
          background-color: #FADBD8;
          color: #1e293b;
          font-weight: 700;
          text-align: center;
          vertical-align: middle;
          font-size: 9.75px;
          line-height: 1.2;
        }

        .slip-table thead tr:first-child th {
          border-bottom: 1px solid #cbd5e1;
        }

        .slip-table tbody tr:hover {
          background-color: #f8fafc;
        }

        .slip-table .cell-center { text-align: center; }
        .slip-table .cell-left { text-align: left; }
        .slip-table .cell-right { text-align: right; }
        .slip-table .exp-code-cell {
          color: #b91c1c;
          font-weight: 700;
          text-align: center;
        }

        .pay-slip-box {
          border: 1.5px solid #F5B7B1;
          background: #FDEDEC;
          height: 24px;
          width: 120px;
          display: inline-block;
          vertical-align: middle;
          border-radius: 2px;
        }
      `}</style>

      {/* Top Action Bar */}
      <div 
        className="no-print" 
        style={{ 
          padding: '1rem 1.25rem', 
          marginBottom: '1rem', 
          background: '#ffffff', 
          border: '1px solid #E2E8F0',
          borderRadius: '14px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 1px 2px rgba(0, 0, 0, 0.02)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em', margin: 0 }}>
                Payment Ready Report
              </h2>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '2px 9px',
                borderRadius: '6px',
                fontSize: '0.7rem',
                fontWeight: 700,
                backgroundColor: '#ECFDF5',
                color: '#059669',
                border: '1px solid #A7F3D0'
              }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#10B981', display: 'inline-block' }}></span>
                STATUS: READY
                <Lock size={11} style={{ marginLeft: '1px', opacity: 0.8 }} />
              </span>
            </div>
            <p style={{ fontSize: '0.81rem', color: '#64748B', margin: '3px 0 0 0', fontWeight: 400 }}>
              Authoritative slip transaction listing of accounts validated and ready for payment disbursement.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportingExcel || isPrinting || loading || records.length === 0}
              className="ph-action-btn"
            >
              {exportingExcel ? (
                <>
                  <RefreshCw size={14} className="animate-spin text-success" />
                  <span>Exporting...</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet size={14} style={{ color: '#16A34A' }} />
                  <span>Export Excel</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={isPrinting || exportingExcel || loading || records.length === 0}
              className="ph-action-btn"
            >
              {isPrinting ? (
                <>
                  <RefreshCw size={14} className="animate-spin" style={{ color: '#2563EB' }} />
                  <span>Generating PDF...</span>
                </>
              ) : (
                <>
                  <Download size={14} style={{ color: '#4F46E5' }} />
                  <span>Export PDF</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={isPrinting || exportingExcel || loading || records.length === 0}
              className="ph-action-btn ph-action-btn--primary"
            >
              <Printer size={14} />
              <span>Print Report</span>
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="payment-ready-filter-grid">
          {/* Billing Month Dropdown */}
          <div>
            <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
              Billing Month
            </label>
            <ModernSelect
              ariaLabel="Billing Month"
              icon={Calendar}
              value={billingMonth}
              onChange={(val) => setBillingMonth(val)}
              options={[
                { value: 'ALL', label: 'All Billing Months' },
                ...availableMonths.map((m) => ({ value: m, label: m }))
              ]}
            />
          </div>

          {/* Division Dropdown */}
          <div>
            <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
              Division
            </label>
            <ModernSelect
              ariaLabel="Division"
              icon={Building}
              value={division}
              onChange={(val) => setDivision(val)}
              options={divisionsList.map((d) => ({
                value: d,
                label: d === 'ALL' ? 'All Divisions' : d
              }))}
            />
          </div>

          {/* Account Number Search */}
          <div>
            <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
              Account Number
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                className="pr-filter-input"
                placeholder="Search Account No..."
                value={accountNo}
                onChange={(e) => setAccountNo(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchReport()}
              />
              <Search size={14} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8', pointerEvents: 'none' }} />
            </div>
          </div>

          {/* Customer Name Search */}
          <div>
            <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
              Customer Name
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                className="pr-filter-input"
                placeholder="Search Customer Name..."
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchReport()}
              />
              <Search size={14} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8', pointerEvents: 'none' }} />
            </div>
          </div>

          {/* Payment Status (Locked Display) */}
          <div>
            <label style={{ display: 'block', fontSize: '0.69rem', fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '5px' }}>
              Payment Status
            </label>
            <div style={{
              height: '38px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0 12px',
              background: '#ECFDF5',
              border: '1px solid #A7F3D0',
              borderRadius: '10px',
              fontSize: '0.8rem',
              fontWeight: 600,
              color: '#059669'
            }}>
              <CheckCircle2 size={14} />
              <span>READY (Locked)</span>
            </div>
          </div>

          {/* Refresh / Apply Button */}
          <div>
            <button
              type="button"
              onClick={fetchReport}
              disabled={loading}
              className="ph-action-btn"
              style={{
                width: '100%',
                height: '38px',
                justifyContent: 'center',
                borderRadius: '10px',
                fontSize: '0.82rem',
              }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} style={{ color: '#2563EB' }} />
              <span>Apply Filters</span>
            </button>
          </div>
        </div>
      </div>

      {/* Summary KPI Ribbon */}
      <div 
        className="metrics-grid payment-ready-kpi-grid no-print" 
      >
        <div className="payment-ready-kpi-card">
          <div>
            <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
              PAYMENT READY CUSTOMERS
            </span>
            <span style={{ fontSize: '1.4rem', fontWeight: 800, color: '#34c759', fontVariantNumeric: 'tabular-nums' }}>
              {summary.totalPaymentReadyCustomers || 0}
            </span>
          </div>
          <div style={{ width: '40px', height: '40px', flexShrink: 0, borderRadius: '14px', background: 'rgba(52, 199, 89, 0.1)', color: '#34c759', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CheckCircle2 size={20} />
          </div>
        </div>

        <div className="payment-ready-kpi-card">
          <div>
            <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
              TOTAL AMOUNT (GROSS)
            </span>
            <span style={{ fontSize: '1.3rem', fontWeight: 800, color: '#007aff', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
              LKR {formatAlwaysNumber(summary.totalAmountSum)}
            </span>
          </div>
          <div style={{ width: '40px', height: '40px', flexShrink: 0, borderRadius: '14px', background: 'rgba(0, 122, 255, 0.1)', color: '#007aff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <DollarSign size={20} />
          </div>
        </div>

        <div className="payment-ready-kpi-card">
          <div>
            <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
              TOTAL SET OFF &amp; STAMP
            </span>
            <span style={{ fontSize: '1.3rem', fontWeight: 800, color: '#ff9500', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
              LKR {formatAlwaysNumber((summary.totalBillSetOffSum || 0) + (summary.totalStampDutySum || 0))}
            </span>
          </div>
          <div style={{ width: '40px', height: '40px', flexShrink: 0, borderRadius: '14px', background: 'rgba(255, 149, 0, 0.1)', color: '#ff9500', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Building size={20} />
          </div>
        </div>

        <div className="payment-ready-kpi-card">
          <div>
            <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
              NET PAYABLE (L9001)
            </span>
            <span style={{ fontSize: '1.3rem', fontWeight: 800, color: '#5856d6', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
              LKR {formatAlwaysNumber(summary.totalAmountPayableSum)}
            </span>
          </div>
          <div style={{ width: '40px', height: '40px', flexShrink: 0, borderRadius: '14px', background: 'rgba(88, 86, 214, 0.1)', color: '#5856d6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <FileText size={20} />
          </div>
        </div>
      </div>

      {/* Slip Transaction Listing Presentation Card (Exact Reference Reproduction) */}
      <div className="slip-wrapper card" style={{
        padding: '1.25rem 1.35rem',
        background: '#ffffff',
        border: '1px solid rgba(226, 232, 240, 0.75)',
        boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)',
        borderRadius: '16px',
        minWidth: 0,
        width: '100%',
        maxWidth: '100%',
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box'
      }}>
        {/* Slip Header Banner */}
        <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
          <h3 style={{
            fontSize: '13px',
            fontWeight: 800,
            color: '#1e293b',
            letterSpacing: '0.4px',
            textTransform: 'uppercase',
            margin: '0 0 1rem 0'
          }}>
            SLIP TRANSACTION LISTING - PAYMENT OF NET ACCOUNTING / NET PLUS / NET PLUS PLUS FOR THE MONTH OF {summary.selectedBillingMonth || 'ALL BILLING MONTHS'}
          </h3>

          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '0.75rem',
            fontSize: '10.5px',
            fontWeight: 700,
            color: '#334155'
          }}>
            {/* Left Subheader */}
            <div style={{ textAlign: 'left', lineHeight: 1.6 }}>
              <div>{summary.costCentre || 'COST CENTRE - EASTERN PROVINCE / AMPARA'}</div>
              <div>PAYMENT DATE - {summary.paymentDate || '2026.08.24'}</div>
            </div>

            {/* Right Subheader: Pay Slip & Cheque Boxes */}
            <div style={{ textAlign: 'right', lineHeight: 1.8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', marginBottom: '4px' }}>
                <span>PAY SLIP NO :</span>
                <span className="pay-slip-box"></span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
                <span>CHEQUE NO :</span>
                <span className="pay-slip-box"></span>
              </div>
            </div>
          </div>
        </div>

        {/* Loading / Error states */}
        {loading ? (
          <div style={{ padding: '3rem 0', textAlign: 'center', color: '#64748b' }}>
            <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 8px auto', display: 'block', color: '#2563eb' }} />
            <span>Compiling Payment Ready Listing...</span>
          </div>
        ) : error ? (
          <div style={{ padding: '1.5rem', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', color: '#dc2626', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <AlertCircle size={20} />
            <span>{error}</span>
          </div>
        ) : records.length === 0 ? (
          <div style={{ padding: '3rem 0', textAlign: 'center', color: '#94a3b8' }}>
            No payment ready records match the selected month and division parameters.
          </div>
        ) : (
          <>
          {/* Table Reproduction */}
          <div className="slip-table-container">
            <table className="slip-table">
              <thead>
                <tr>
                  <th rowSpan="2" style={{ width: '2.8%' }}>S.No</th>
                  <th rowSpan="2" style={{ width: '6.8%' }}>Account No:</th>
                  <th rowSpan="2" style={{ width: '14.5%', minWidth: '105px' }}>Customer Name</th>
                  <th rowSpan="2" style={{ width: '5.2%' }}>Ref No:</th>
                  <th colSpan="2" style={{ width: '12.4%' }}>Bill Period</th>
                  <th colSpan="3" style={{ width: '12.9%' }}>Units (KWh)</th>
                  <th rowSpan="2" style={{ width: '4.1%' }}>Unit<br/>Cost</th>
                  <th rowSpan="2" style={{ width: '4.3%' }}>Exp.<br/>Code</th>
                  <th rowSpan="2" style={{ width: '4.1%' }}>Bank<br/>Code</th>
                  <th rowSpan="2" style={{ width: '4.3%' }}>Branch<br/>Code</th>
                  <th rowSpan="2" style={{ width: '7.8%' }}>Account No:</th>
                  <th rowSpan="2" style={{ width: '6.8%' }}>Total<br/>Amount</th>
                  <th rowSpan="2" style={{ width: '5.4%' }}>Bill<br/>Set off</th>
                  <th rowSpan="2" style={{ width: '5.2%' }}>Stamp Duty<br/>L5229</th>
                  <th rowSpan="2" style={{ width: '7.4%' }}>Amount Payable<br/>L9001</th>
                </tr>
                <tr>
                  <th style={{ width: '6.2%' }}>From</th>
                  <th style={{ width: '6.2%' }}>To</th>
                  <th style={{ width: '4.3%' }}>Imports</th>
                  <th style={{ width: '4.3%' }}>Exports</th>
                  <th style={{ width: '4.3%' }}>Net</th>
                </tr>
              </thead>
              <tbody>
                {displayedRecords.map((r, idx) => (
                  <tr key={idx}>
                    <td className="cell-center">{r.sNo}</td>
                    <td className="cell-center" style={{ fontWeight: 600 }}>{r.accountNo}</td>
                    <td className="cell-left">{r.customerName}</td>
                    <td className="cell-center">{r.refNo || '-'}</td>
                    <td className="cell-center">{r.billingPeriodFrom || '-'}</td>
                    <td className="cell-center">{r.billingPeriodTo || '-'}</td>
                    <td className="cell-right">{r.importUnits !== undefined ? r.importUnits.toLocaleString() : '-'}</td>
                    <td className="cell-right">{r.exportUnits !== undefined ? r.exportUnits.toLocaleString() : '-'}</td>
                    <td className="cell-right" style={{ fontWeight: 600 }}>
                      {(() => {
                        const net = (r.exportUnits !== undefined && r.importUnits !== undefined)
                          ? (Number(r.exportUnits) || 0) - (Number(r.importUnits) || 0)
                          : (r.netUnits !== undefined ? r.netUnits : '-');
                        return typeof net === 'number' ? net.toLocaleString() : '-';
                      })()}
                    </td>
                    <td className="cell-right">{r.unitCost ? r.unitCost.toFixed(2) : '0.00'}</td>
                    <td className="exp-code-cell">{r.expCode || 'L5001'}</td>
                    <td className="cell-center">{r.bankCode || '-'}</td>
                    <td className="cell-center">{r.branchCode || '-'}</td>
                    <td className="cell-center" style={{ fontFamily: 'monospace', fontSize: '10.5px' }}>{r.bankAccountNo || '-'}</td>
                    <td className="cell-right" style={{ fontWeight: 600 }}>{formatAmount(r.totalAmount)}</td>
                    <td className="cell-right">{formatAmount(r.billSetOff)}</td>
                    <td className="cell-right">{formatAmount(r.stampDuty)}</td>
                    <td className="cell-right" style={{ fontWeight: 700, color: '#1e293b' }}>{formatAmount(r.amountPayable)}</td>
                  </tr>
                ))}

                {/* Summary Totals Footer Row */}
                <tr style={{ background: '#f8fafc', fontWeight: 800, borderTop: '2px solid #94a3b8' }}>
                  <td colSpan="14" style={{ textAlign: 'right', paddingRight: '12px', fontSize: '11px', textTransform: 'uppercase' }}>
                    TOTAL ({records.length} CUSTOMERS)
                  </td>
                  <td className="cell-right" style={{ fontSize: '11px', color: '#1e293b', borderTop: '2px solid #94a3b8' }}>
                    {formatAlwaysNumber(summary.totalAmountSum)}
                  </td>
                  <td className="cell-right" style={{ fontSize: '11px', borderTop: '2px solid #94a3b8' }}>
                    {formatAlwaysNumber(summary.totalBillSetOffSum)}
                  </td>
                  <td className="cell-right" style={{ fontSize: '11px', borderTop: '2px solid #94a3b8' }}>
                    {formatAlwaysNumber(summary.totalStampDutySum)}
                  </td>
                  <td className="cell-right" style={{ fontSize: '11.5px', color: '#0f172a', borderTop: '2px solid #94a3b8' }}>
                    {formatAlwaysNumber(summary.totalAmountPayableSum)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Slip Table Pagination Controls */}
          {totalRows > 0 && (
            <div className="no-print" style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem',
              marginTop: '0.85rem',
              padding: '0.65rem 0.95rem',
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', fontSize: '0.82rem', color: '#64748b' }}>
                <span>
                  Showing <strong style={{ color: '#0f172a' }}>{startIndex}</strong> to <strong style={{ color: '#0f172a' }}>{endIndex}</strong> of <strong style={{ color: '#0f172a' }}>{totalRows.toLocaleString()}</strong> records
                </span>
                <span style={{ color: '#cbd5e1' }}>•</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span>Per page:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    style={{
                      padding: '2px 8px',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: '#ffffff',
                      color: '#0f172a',
                      outline: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value={250}>250</option>
                    <option value="ALL">All ({totalRows.toLocaleString()})</option>
                  </select>
                </div>
              </div>

              {!isAll && totalPages > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <button
                    onClick={() => setCurrentPage(1)}
                    disabled={validCurrentPage === 1}
                    title="First Page"
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: validCurrentPage === 1 ? '#f1f5f9' : '#ffffff',
                      color: validCurrentPage === 1 ? '#94a3b8' : '#0f172a',
                      cursor: validCurrentPage === 1 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    <ChevronsLeft size={14} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={validCurrentPage === 1}
                    title="Previous Page"
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: validCurrentPage === 1 ? '#f1f5f9' : '#ffffff',
                      color: validCurrentPage === 1 ? '#94a3b8' : '#0f172a',
                      cursor: validCurrentPage === 1 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    <ChevronLeft size={14} />
                  </button>

                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#334155', padding: '0 8px' }}>
                    Page {validCurrentPage} of {totalPages}
                  </span>

                  <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={validCurrentPage === totalPages}
                    title="Next Page"
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: validCurrentPage === totalPages ? '#f1f5f9' : '#ffffff',
                      color: validCurrentPage === totalPages ? '#94a3b8' : '#0f172a',
                      cursor: validCurrentPage === totalPages ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    <ChevronRight size={14} />
                  </button>
                  <button
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={validCurrentPage === totalPages}
                    title="Last Page"
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      backgroundColor: validCurrentPage === totalPages ? '#f1f5f9' : '#ffffff',
                      color: validCurrentPage === totalPages ? '#94a3b8' : '#0f172a',
                      cursor: validCurrentPage === totalPages ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    <ChevronsRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
          </>
        )}

        {/* Footer Meta */}
        <div style={{
          marginTop: '1rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem',
          fontSize: '10px',
          color: '#64748b'
        }}>
          <div>
            Ceylon Electricity Board &bull; EDL Customer Billing Management System &bull; Payment Control Verified
          </div>
          <div>
            Generated: {summary.reportGeneratedDate || new Date().toLocaleString()}
          </div>
        </div>
      </div>

      {/* PDF Generation Modal Overlay */}
      {isPrinting && (
        <div className="no-print" style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(3px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            padding: '2rem 2.5rem',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            maxWidth: '380px',
            width: '90%',
            border: '1px solid #e2e8f0'
          }}>
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              backgroundColor: '#eff6ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '1rem'
            }}>
              <RefreshCw size={28} className="animate-spin text-primary" style={{ color: '#2563eb' }} />
            </div>

            <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#0f172a', margin: '0 0 0.5rem 0' }}>
              Generating PDF...
            </h3>
            
            <p style={{ fontSize: '0.85rem', color: '#64748b', margin: '0 0 1.25rem 0', lineHeight: 1.5 }}>
              Compiling printable slip transaction listing for {records.length} customers. Opening system print preview.
            </p>

            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 12px',
              borderRadius: '16px',
              backgroundColor: '#ecfdf5',
              color: '#059669',
              fontSize: '0.75rem',
              fontWeight: 600,
              border: '1px solid #a7f3d0'
            }}>
              <CheckCircle2 size={13} />
              <span>Report Ready for Printing &amp; PDF Export</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PaymentReadyReportView;

