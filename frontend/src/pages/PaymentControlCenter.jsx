import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  Clock,
  DollarSign,
  ShieldCheck,
  Search,
  Filter,
  RefreshCw,
  Eye,
  Layers,
  FileCheck2,
  XCircle,
  HelpCircle,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Lock,
  Unlock,
  AlertCircle,
  Calendar,
  Building,
  User,
  Zap,
  FileText,
  SlidersHorizontal,
  X,
  Check,
  Wrench,
  ArrowRight,
  RotateCcw,
  MoreHorizontal
} from 'lucide-react';

const DIVISIONS = ['ALL', 'Ampara', 'Batticaloa', 'Trincomalee', 'Valaichenai', 'Kalmunai'];

const formatLKR = (val) => {
  if (val == null || isNaN(val)) return '—';
  return 'LKR ' + Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const CustomSelect = ({ label, value, onChange, options, icon: Icon, activeColor = '#2563eb' }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isFiltered = value !== 'ALL';
  const selectedOption = options.find(o => o.value === value) || { label: value, value };

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          background: isFiltered ? 'rgba(59, 130, 246, 0.08)' : '#F8FAFC',
          border: isFiltered
            ? '1px solid rgba(59, 130, 246, 0.4)'
            : (isOpen ? '1px solid #94A3B8' : '1px solid #E2E8F0'),
          borderRadius: '7px',
          padding: '0.24rem 0.55rem',
          cursor: 'pointer',
          outline: 'none',
          boxShadow: isOpen ? '0 0 0 2px rgba(59, 130, 246, 0.15)' : 'none',
          transition: 'all 0.15s ease',
          userSelect: 'none'
        }}
      >
        {Icon && <Icon size={14} style={{ color: isFiltered ? activeColor : '#0284c7' }} />}
        {label && (
          <span style={{ fontSize: '0.74rem', fontWeight: 600, color: isFiltered ? activeColor : '#64748B' }}>
            {label}:
          </span>
        )}
        <span style={{ fontSize: '0.78rem', fontWeight: 600, color: isFiltered ? activeColor : '#1E293B', whiteSpace: 'nowrap' }}>
          {selectedOption.label}
        </span>
        <ChevronDown
          size={12}
          style={{
            color: isFiltered ? activeColor : '#64748B',
            transform: isOpen ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.15s ease'
          }}
        />
      </button>

      {isOpen && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 4px)',
          left: 0,
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: '8px',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
          minWidth: '175px',
          maxHeight: '260px',
          overflowY: 'auto',
          zIndex: 1100,
          padding: '0.3rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px'
        }}>
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  padding: '0.4rem 0.65rem',
                  background: isSelected ? 'rgba(59, 130, 246, 0.1)' : 'transparent',
                  border: 'none',
                  borderRadius: '5px',
                  fontSize: '0.75rem',
                  fontWeight: isSelected ? 700 : 500,
                  color: isSelected ? '#2563eb' : '#1E293B',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background 0.12s ease'
                }}
                onMouseEnter={(e) => {
                  if (!isSelected) e.currentTarget.style.background = '#F1F5F9';
                }}
                onMouseLeave={(e) => {
                  if (!isSelected) e.currentTarget.style.background = 'transparent';
                }}
              >
                <span>{opt.label}</span>
                {isSelected && <Check size={13} style={{ color: '#2563eb', flexShrink: 0 }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const PaymentControlCenter = () => {
  const navigate = useNavigate();
  const { user, authFetch } = useAuth();
  const { showToast, showConfirm, showPrompt } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  // ── Filters & Navigation State ─────────────────────────────────────
  const [searchParams] = useSearchParams();
  const urlTab = searchParams.get('tab');
  const urlHoldReason = searchParams.get('holdReason');

  const [billingPeriod, setBillingPeriod] = useState('ALL');
  const [division, setDivision] = useState('ALL');
  const [activeTab, setActiveTab] = useState(urlTab || 'ALL'); // ALL, READY, ON_HOLD, REVIEW, BATCHES, HISTORY
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [validationFilter, setValidationFilter] = useState('ALL');
  const [holdReasonFilter, setHoldReasonFilter] = useState(urlHoldReason || 'ALL');
  const [netTypeFilter, setNetTypeFilter] = useState('ALL');
  const [multiPaymentFilter, setMultiPaymentFilter] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [pageSize, setPageSize] = useState(15);
  const [searchFocused, setSearchFocused] = useState(false);

  // ── Canonical Data State ───────────────────────────────────────────
  const [summary, setSummary] = useState({
    totalCustomers: 0,
    customerCount: 0,
    totalPaymentRecords: 0,
    multiPaymentCount: 0,
    multiPaymentCustomersCount: 0,
    paymentReadyCount: 0,
    onHoldCount: 0,
    reviewCount: 0,
    totalPayable: 0,
    totalOnHold: 0
  });

  const [customersData, setCustomersData] = useState({
    content: [],
    totalElements: 0,
    totalPages: 1
  });

  const [batches, setBatches] = useState([]);
  const [historyItems, setHistoryItems] = useState([]);
  const [availableMonths, setAvailableMonths] = useState([]);

  const monthOptions = useMemo(() => [
    { value: 'ALL', label: 'All Approved Months' },
    ...availableMonths.map(m => ({ value: m, label: m }))
  ], [availableMonths]);

  const paymentStatusOptions = useMemo(() => [
    { value: 'ALL', label: 'All Statuses' },
    { value: 'READY', label: 'READY' },
    { value: 'ON_HOLD', label: 'ON HOLD' },
    { value: 'REVIEW', label: 'REVIEW' },
    { value: 'PAID', label: 'PAID' },
    { value: 'PROCESSING', label: 'PROCESSING' },
    { value: 'APPROVED', label: 'APPROVED' },
    { value: 'REJECTED', label: 'REJECTED' }
  ], []);

  const validationOptions = useMemo(() => [
    { value: 'ALL', label: 'All Validation' },
    { value: 'VALID', label: 'VALID' },
    { value: 'WARNING', label: 'WARNING' },
    { value: 'ERROR', label: 'ERROR' }
  ], []);

  const holdReasonOptions = useMemo(() => [
    { value: 'ALL', label: 'All Reasons' },
    { value: 'Name Mismatch', label: 'Name Mismatch' },
    { value: 'Missing Information', label: 'Missing Information' },
    { value: 'Invalid Bank Details', label: 'Invalid Bank Details' },
    { value: 'Unit Rate Mismatch', label: 'Unit Rate Mismatch' },
    { value: 'Net Type Mismatch', label: 'Net Type Mismatch' },
    { value: 'Payment Mismatch', label: 'Payment Mismatch' },
    { value: 'Payment Hold Active', label: 'Payment Hold Active' },
    { value: 'No Billing Data', label: 'No Billing Data' }
  ], []);

  const netTypeOptions = useMemo(() => [
    { value: 'ALL', label: 'All Net Types' },
    { value: 'Net Plus', label: 'Net Plus' },
    { value: 'Net Plus Plus', label: 'Net Plus Plus' },
    { value: 'Net Metering', label: 'Net Metering' },
    { value: 'Net Accounting', label: 'Net Accounting' }
  ], []);

  // ── UI / Selection State ───────────────────────────────────────────
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [selectedRecords, setSelectedRecords] = useState(new Set());
  const [expandedCustomers, setExpandedCustomers] = useState(new Set());
  const [activeDropdownAccount, setActiveDropdownAccount] = useState(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!e.target.closest('.action-dropdown-container')) {
        setActiveDropdownAccount(null);
      }
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  const toggleExpandCustomer = (accNo) => {
    setExpandedCustomers(prev => {
      const next = new Set(prev);
      if (next.has(accNo)) next.delete(accNo);
      else next.add(accNo);
      return next;
    });
  };

  const expandAllCustomers = () => {
    setExpandedCustomers(new Set(customersData.content.map(c => c.accountNo)));
  };

  const collapseAllCustomers = () => {
    setExpandedCustomers(new Set());
  };

  // ── Modals & Drawer State ──────────────────────────────────────────
  const [selectedCustomerDetails, setSelectedCustomerDetails] = useState(null);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState('overview'); // overview, mismatches, checklist, resolve
  const [correctionForm, setCorrectionForm] = useState({});
  const [batchReviewModalOpen, setBatchReviewModalOpen] = useState(false);
  const [selectedBatchDetails, setSelectedBatchDetails] = useState(null);
  const [batchDetailsModalOpen, setBatchDetailsModalOpen] = useState(false);
  const [summaryModalCard, setSummaryModalCard] = useState(null);
  const [hoveredCard, setHoveredCard] = useState(null);

  // ── 1. Load Canonical Summary (Invariant under table filters) ───────
  const fetchSummary = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (billingPeriod && billingPeriod !== 'ALL') params.append('billingPeriod', billingPeriod);
      if (division && division !== 'ALL') params.append('division', division);

      const res = await authFetch(`/api/payments/summary?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setSummary(data);
      }
    } catch (err) {
      console.error('Failed to load canonical summary:', err);
    }
  }, [billingPeriod, division, authFetch]);

  // ── 2. Load Customers Table (Paginated & Server-filtered) ───────────
  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (billingPeriod && billingPeriod !== 'ALL') params.append('billingPeriod', billingPeriod);
      if (division && division !== 'ALL') params.append('division', division);

      // Tab mapping to category filter
      if (activeTab === 'READY') {
        params.append('category', 'READY');
      } else if (activeTab === 'ON_HOLD') {
        params.append('category', 'ON_HOLD');
      } else if (activeTab === 'REVIEW') {
        params.append('category', 'REVIEW');
      } else if (statusFilter !== 'ALL') {
        params.append('category', statusFilter);
      }

      if (searchQuery.trim()) params.append('search', searchQuery.trim());
      if (holdReasonFilter !== 'ALL') params.append('holdReason', holdReasonFilter);
      if (validationFilter !== 'ALL') params.append('validationStatus', validationFilter);
      if (netTypeFilter !== 'ALL') params.append('netType', netTypeFilter);
      if (multiPaymentFilter) params.append('multiPaymentOnly', 'true');
      params.append('page', currentPage);
      params.append('size', pageSize);

      const res = await authFetch(`/api/payments/customers?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setCustomersData(data);
      }
    } catch (err) {
      console.error('Failed to load customers:', err);
    } finally {
      setLoading(false);
    }
  }, [billingPeriod, division, activeTab, statusFilter, searchQuery, holdReasonFilter, validationFilter, netTypeFilter, multiPaymentFilter, currentPage, pageSize, authFetch]);

  // ── 3. Load Batches ────────────────────────────────────────────────
  const fetchBatches = useCallback(async () => {
    try {
      const res = await authFetch('/api/payments/batches');
      if (res.ok) {
        const data = await res.json();
        setBatches(data || []);
      }
    } catch (err) {
      console.error('Failed to load batches:', err);
    }
  }, [authFetch]);

  // ── 4. Load History ────────────────────────────────────────────────
  const fetchHistory = useCallback(async () => {
    try {
      const res = await authFetch('/api/payments/history');
      if (res.ok) {
        const data = await res.json();
        setHistoryItems(data || []);
      }
    } catch (err) {
      console.error('Failed to load payment history:', err);
    }
  }, [authFetch]);

  // ── 5. Load Available Billing Months ───────────────────────────────
  useEffect(() => {
    const loadMonths = async () => {
      try {
        let res = await authFetch('/api/payments/months');
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list) && list.length > 0) {
            setAvailableMonths(list.map(m => typeof m === 'string' ? m : (m.billingMonth || m.name)).filter(Boolean));
            return;
          }
        }
        res = await authFetch('/api/officer/monthly-directory/months');
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list)) {
            setAvailableMonths(list.map(m => m.billingMonth || m.name).filter(Boolean));
          }
        }
      } catch (e) {
        console.error('Failed to load months:', e);
      }
    };
    loadMonths();
  }, [authFetch]);

  // React to filter changes
  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    if (activeTab === 'BATCHES') {
      fetchBatches();
    } else if (activeTab === 'HISTORY') {
      fetchHistory();
    } else {
      fetchCustomers();
    }
  }, [activeTab, fetchCustomers, fetchBatches, fetchHistory]);

  const handleRefresh = () => {
    fetchSummary();
    if (activeTab === 'BATCHES') fetchBatches();
    else if (activeTab === 'HISTORY') fetchHistory();
    else fetchCustomers();
  };

  const handleResetFilters = () => {
    setBillingPeriod('ALL');
    setDivision('ALL');
    setActiveTab('ALL');
    setStatusFilter('ALL');
    setValidationFilter('ALL');
    setHoldReasonFilter('ALL');
    setNetTypeFilter('ALL');
    setMultiPaymentFilter(false);
    setSearchQuery('');
    setCurrentPage(0);
  };

  // Helper to generate pagination page numbers layout
  const getPageNumbers = () => {
    const totalPages = customersData.totalPages || 1;
    const pageNumbers = [];
    if (totalPages <= 7) {
      for (let i = 0; i < totalPages; i++) {
        pageNumbers.push(i);
      }
    } else {
      pageNumbers.push(0);
      let start = Math.max(1, currentPage - 1);
      let end = Math.min(totalPages - 2, currentPage + 1);

      if (currentPage <= 2) {
        end = 3;
      } else if (currentPage >= totalPages - 3) {
        start = totalPages - 4;
      }

      if (start > 1) {
        pageNumbers.push('ellipsis-left');
      }

      for (let i = start; i <= end; i++) {
        pageNumbers.push(i);
      }

      if (end < totalPages - 2) {
        pageNumbers.push('ellipsis-right');
      }

      pageNumbers.push(totalPages - 1);
    }
    return pageNumbers;
  };

  // ── Selection for Batch (Only READY records permitted) ─────────────
  const toggleSelectRecord = (recordKey, isEligible, accNo) => {
    if (!isEligible) {
      showToast(`Record ${accNo || recordKey} cannot be selected: Only PAYMENT READY records can enter a payment batch.`, 'warning');
      return;
    }
    const next = new Set(selectedRecords);
    if (next.has(recordKey)) next.delete(recordKey);
    else next.add(recordKey);
    setSelectedRecords(next);
  };

  const toggleSelectCustomer = (customer) => {
    const pList = Array.isArray(customer.payments) && customer.payments.length > 0 ? customer.payments : [customer];
    const readyPayments = pList.filter(p => p.paymentStatus === 'READY' || p.isEligible);
    if (readyPayments.length === 0) {
      showToast(`Customer ${customer.accountNo} has no PAYMENT READY records to select.`, 'warning');
      return;
    }
    const next = new Set(selectedRecords);
    const allSelected = readyPayments.every(p => next.has(p.recordKey || p.accountNo));
    if (allSelected) {
      readyPayments.forEach(p => next.delete(p.recordKey || p.accountNo));
      showToast(`Deselected all records for customer ${customer.accountNo}`);
    } else {
      readyPayments.forEach(p => next.add(p.recordKey || p.accountNo));
      showToast(`Selected ${readyPayments.length} ready record(s) for customer ${customer.accountNo}`);
    }
    setSelectedRecords(next);
  };

  const selectCustomerAllRecords = (accountNo) => {
    const cust = customersData.content.find(c => c.accountNo === accountNo);
    if (!cust) return;
    toggleSelectCustomer(cust);
  };

  const selectAllEligibleVisible = () => {
    const allReadyPayments = [];
    customersData.content.forEach(c => {
      const pList = Array.isArray(c.payments) && c.payments.length > 0 ? c.payments : [c];
      pList.forEach(p => {
        if (p.paymentStatus === 'READY' || p.isEligible) {
          allReadyPayments.push(p);
        }
      });
    });

    if (allReadyPayments.length === 0) {
      showToast('No PAYMENT READY records available on this page to select.', 'warning');
      return;
    }
    const allSelected = allReadyPayments.every(p => selectedRecords.has(p.recordKey || p.accountNo));
    const next = new Set(selectedRecords);
    if (allSelected) {
      allReadyPayments.forEach(p => next.delete(p.recordKey || p.accountNo));
    } else {
      allReadyPayments.forEach(p => next.add(p.recordKey || p.accountNo));
    }
    setSelectedRecords(next);
  };

  // ── Release All Payments for Customer (Preserving Individual Records) ───
  const handleReleaseCustomerPayments = async (accountNo) => {
    const confirmed = await showConfirm({
      title: 'Approve Accumulated Obligations',
      message: `Release all payment holds and approve accumulated payment obligations for customer ${accountNo}?`,
      confirmText: 'Release All Holds',
      cancelText: 'Cancel',
      type: 'confirm'
    });
    if (!confirmed) return;
    setActionLoading(true);
    try {
      const res = await authFetch(`/api/payments/customers/${accountNo}/release-all`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok) {
        showToast(data.message || `Customer ${accountNo} payments released successfully!`);
        fetchSummary();
        fetchCustomers();
      } else {
        showToast(data.message || 'Release failed', 'error');
      }
    } catch (e) {
      showToast('Release error: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // ── Open Detail Drawer / Modal ─────────────────────────────────────
  const openCustomerDetails = async (accountNo, rowBillingMonth, initialTab = 'overview', recordKey = null) => {
    setActionLoading(true);
    try {
      const bp = rowBillingMonth || billingPeriod;
      const params = new URLSearchParams();
      if (bp && bp !== 'ALL') params.append('billingPeriod', bp);
      if (recordKey) params.append('recordKey', recordKey);
      const res = await authFetch(`/api/payments/customers/${accountNo}?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setSelectedCustomerDetails(data);
        const rec = data.record || {};
        setCorrectionForm({
          customerName: rec.customerName || rec.masterName || '',
          bankAccountNo: rec.bankAccountNo || rec.masterBankAccountNo || '',
          bankCode: rec.bankCode || rec.masterBankCode || '',
          branchCode: rec.branchCode || rec.masterBranchCode || '',
          solarType: rec.solarType || rec.masterNetType || '',
          unitRate: rec.unitRate || rec.masterUnitRate || ''
        });
        setDrawerTab(initialTab);
        setDetailsModalOpen(true);
      } else {
        const err = await res.json();
        showToast(err.message || 'Failed to open customer details', 'error');
      }
    } catch (e) {
      showToast('Error fetching customer details: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // ── Save Staging Correction & Auto Re-validate ─────────────────────
  const handleSaveCorrection = async () => {
    if (!selectedCustomerDetails) return;
    setActionLoading(true);
    try {
      const acc = selectedCustomerDetails.record?.accountNo || selectedCustomerDetails.customerInfo?.accountNumber;
      const bp = selectedCustomerDetails.billingInfo?.billingMonth || billingPeriod;
      const rk = selectedCustomerDetails.recordKey || selectedCustomerDetails.record?.recordKey;
      const params = new URLSearchParams();
      if (bp && bp !== 'ALL') params.append('billingPeriod', bp);

      const res = await authFetch(`/api/payments/customers/${acc}/correct?${params.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(correctionForm)
      });
      const data = await res.json();
      if (res.ok) {
        showToast(data.message || 'Correction saved and re-validated successfully!', data.newStatus === 'READY' ? 'success' : 'warning');
        openCustomerDetails(acc, bp, 'overview', rk);
        fetchSummary();
        fetchCustomers();
      } else {
        showToast(data.message || 'Correction failed', 'error');
      }
    } catch (e) {
      showToast('Correction error: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // ── Toggle Manual Payment Hold ─────────────────────────────────────
  const handleToggleHold = async (accountNo, currentHold, rowBillingMonth, recordKey = null) => {
    let reason = null;
    if (!currentHold) {
      reason = await showPrompt({
        title: 'Place Customer on Payment Hold',
        message: `Specify reason for placing account #${accountNo} on payment hold:`,
        placeholder: 'e.g. Disputed energy units, master data mismatch...',
        confirmText: 'Activate Hold',
        cancelText: 'Cancel',
        type: 'warning',
        required: false
      });
      if (reason === null) return;
    }

    setActionLoading(true);
    try {
      const bp = rowBillingMonth || billingPeriod;
      const params = new URLSearchParams();
      if (bp && bp !== 'ALL') params.append('billingPeriod', bp);
      params.append('hold', String(!currentHold));
      if (reason) params.append('reason', reason);

      const res = await authFetch(`/api/payments/customers/${accountNo}/toggle-hold?${params.toString()}`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`Payment hold ${!currentHold ? 'activated' : 'released'} for ${accountNo}.`);
        fetchSummary();
        fetchCustomers();
        if (detailsModalOpen) openCustomerDetails(accountNo, bp, drawerTab, recordKey);
      } else {
        showToast(data.message || 'Action failed', 'error');
      }
    } catch (e) {
      showToast('Toggle hold error: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // ── Create Payment Batch (Strict Backend & Frontend Verification) ──
  const handleCreateBatch = async () => {
    setActionLoading(true);
    try {
      const allPayments = [];
      customersData.content.forEach(c => {
        const pList = Array.isArray(c.payments) && c.payments.length > 0 ? c.payments : [c];
        pList.forEach(p => {
          allPayments.push({ ...p, accountNo: c.accountNo });
        });
      });

      const selectedRows = allPayments.filter(c =>
        selectedRecords.has(c.recordKey || c.accountNo) && (c.paymentStatus === 'READY' || c.isEligible)
      );

      if (selectedRows.length === 0) {
        showToast('Cannot create batch: Zero eligible READY records selected.', 'error');
        setActionLoading(false);
        return;
      }

      const readyAccounts = Array.from(new Set(selectedRows.map(c => c.accountNo)));
      const readyRecordKeys = selectedRows.map(c => c.recordKey).filter(Boolean);

      const res = await authFetch('/api/payments/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billingPeriod: billingPeriod !== 'ALL' ? billingPeriod : (availableMonths[0] || 'Current Period'),
          division: division !== 'ALL' ? division : 'ALL',
          accountNos: readyAccounts,
          recordKeys: readyRecordKeys
        })
      });

      const data = await res.json();
      if (res.ok) {
        showToast(`Payment Batch ${data.batchNumber} successfully created with ${data.customerCount || selectedRows.length} payment records!`);
        setSelectedRecords(new Set());
        setBatchReviewModalOpen(false);
        fetchSummary();
        setActiveTab('BATCHES');
      } else {
        showToast(data.message || 'Batch creation failed', 'error');
      }
    } catch (e) {
      showToast('Batch error: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // ── Batch Transitions ──────────────────────────────────────────────
  const handleBatchTransition = async (batchId, action) => {
    let reason = null;
    if (action === 'REJECT') {
      reason = await showPrompt({
        title: 'Reject Payment Batch',
        message: 'Provide supervisory rejection reason for this payment batch:',
        placeholder: 'e.g. Discrepancy in batch total or pending verification...',
        confirmText: 'Reject Batch',
        cancelText: 'Cancel',
        type: 'danger',
        required: true
      });
      if (reason === null) return;
    }

    setActionLoading(true);
    try {
      const res = await authFetch(`/api/payments/batches/${batchId}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason })
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`Batch transitioned to ${data.status} successfully.`);
        fetchBatches();
        if (batchDetailsModalOpen) openBatchDetails(batchId);
      } else {
        showToast(data.message || 'Action failed', 'error');
      }
    } catch (e) {
      showToast('Transition error: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const openBatchDetails = async (batchId) => {
    setActionLoading(true);
    try {
      const res = await authFetch(`/api/payments/batches/${batchId}`);
      if (res.ok) {
        const data = await res.json();
        setSelectedBatchDetails(data);
        setBatchDetailsModalOpen(true);
      } else {
        showToast('Failed to load batch details', 'error');
      }
    } catch (e) {
      showToast('Error loading batch: ' + e.message, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  // Calculations for selected items in Ready table
  const selectedFinancials = useMemo(() => {
    const allPayments = [];
    customersData.content.forEach(c => {
      const pList = Array.isArray(c.payments) && c.payments.length > 0 ? c.payments : [c];
      pList.forEach(p => {
        allPayments.push({ ...p, accountNo: c.accountNo });
      });
    });

    const selRows = allPayments.filter(c => selectedRecords.has(c.recordKey || c.accountNo));
    const eligibleRows = selRows.filter(c => c.paymentStatus === 'READY' || c.isEligible);
    const onHoldRows = selRows.filter(c => c.paymentStatus !== 'READY' && !c.isEligible);

    const totals = eligibleRows.reduce((acc, row) => {
      acc.currentPayment += Number(row.currentPayment || 0);
      acc.outstandingBalance += Number(row.outstandingBalance || 0);
      acc.billSetOff += Number(row.billSetOff || 0);
      acc.retentionMoney += Number(row.retentionMoney || 0);
      acc.totalPayable += Number(row.totalPayable || 0);
      return acc;
    }, { currentPayment: 0, outstandingBalance: 0, billSetOff: 0, retentionMoney: 0, totalPayable: 0 });

    return {
      eligibleCount: eligibleRows.length,
      onHoldCount: onHoldRows.length,
      onHoldAccounts: onHoldRows.map(r => r.accountNo),
      ...totals
    };
  }, [customersData.content, selectedRecords]);

  return (
    <div className="page-wrapper" style={{ minHeight: '100vh', background: 'var(--bg-primary)', padding: '1.75rem 2rem 3.5rem 2rem' }}>
      {/* ── HEADER ───────────────────────────────────────────────────── */}
      <div style={{ marginBottom: '1.75rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', marginBottom: '0.35rem' }}>
            <div style={{
              width: '48px',
              height: '48px',
              borderRadius: '16px',
              background: 'rgba(0, 122, 255, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid rgba(0, 122, 255, 0.2)',
              boxShadow: '0 4px 14px rgba(0, 122, 255, 0.15)'
            }}>
              <CreditCard size={24} style={{ color: '#007AFF' }} />
            </div>
            <div>
              <h1 style={{ fontSize: '1.9rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.03em', margin: 0 }}>
                Payment Control Center
              </h1>
            </div>
          </div>
          <p style={{ color: '#64748B', fontSize: '0.9rem', margin: 0, fontWeight: 500 }}>
            Central Enterprise Payment Verification, Month-Wise Settlement & Batch Approval Console
          </p>
        </div>

        {/* Global Toolbar Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            onClick={handleRefresh}
            className="btn"
            style={{
              background: '#FFFFFF',
              border: '1px solid rgba(226, 232, 240, 0.8)',
              color: '#0F172A',
              padding: '0.6rem 1.25rem',
              borderRadius: '9999px',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.86rem',
              boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
              transition: 'all 0.2s ease'
            }}
          >
            <RefreshCw size={15} className={loading || actionLoading ? 'animate-spin' : ''} style={{ color: '#007AFF' }} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* ── 1. CANONICAL SUMMARY CARDS (6 CARDS IN EXACT ORDER) ──────── */}
      {(() => {
        const renderLkrKpi = (val) => {
          if (val == null || isNaN(val)) return <span style={{ color: '#94A3B8', fontWeight: 600 }}>—</span>;
          const num = Number(val);
          const formatted = num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const [intPart, decPart] = formatted.split('.');
          return (
            <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: '0.22rem', whiteSpace: 'nowrap' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748B', letterSpacing: '0.04em', flexShrink: 0 }}>LKR</span>
              <span style={{
                fontSize: 'clamp(1.22rem, 1.25vw, 1.45rem)',
                fontWeight: 800,
                color: '#0F172A',
                letterSpacing: '-0.025em',
                lineHeight: 1.15,
                fontVariantNumeric: 'tabular-nums'
              }}>
                {intPart}
              </span>
              <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#64748B', letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' }}>
                .{decPart}
              </span>
            </div>
          );
        };

        const summaryCards = [
          {
            key: 'TOTAL_CUSTOMERS',
            label: 'Total Customers',
            icon: User,
            accent: '#2563EB',
            iconBg: '#EFF6FF',
            iconBorder: '#DBEAFE',
            iconColor: '#2563EB',
            value: (summary.totalCustomers || summary.customerCount || 0).toLocaleString(),
            isCurrency: false,
            subtitle: 'Canonical producers',
            fullSubtitle: 'Total canonical solar producers'
          },
          {
            key: 'PAYMENT_READY',
            label: 'Payment Ready',
            icon: CheckCircle2,
            accent: '#059669',
            iconBg: '#ECFDF5',
            iconBorder: '#A7F3D0',
            iconColor: '#059669',
            value: (summary.paymentReadyCount || 0).toLocaleString(),
            isCurrency: false,
            subtitle: 'Verified eligible',
            fullSubtitle: 'Verified eligible for disbursement'
          },
          {
            key: 'PAYMENT_ON_HOLD',
            label: 'Payment On Hold',
            icon: AlertTriangle,
            accent: '#D97706',
            iconBg: '#FFFBEB',
            iconBorder: '#FDE68A',
            iconColor: '#D97706',
            value: (summary.onHoldCount || 0).toLocaleString(),
            isCurrency: false,
            subtitle: 'Validation holds',
            fullSubtitle: 'Withheld by blocking validations'
          },
          {
            key: 'TOTAL_PAYABLE',
            label: 'Payable (ready)',
            icon: DollarSign,
            accent: '#0284C7',
            iconBg: '#F0F9FF',
            iconBorder: '#BAE6FD',
            iconColor: '#0284C7',
            rawValue: summary.totalPayable,
            isCurrency: true,
            subtitle: 'Ready settlement',
            fullSubtitle: 'Ready settlement balance (L9001)'
          },
          {
            key: 'TOTAL_ON_HOLD',
            label: 'On hold',
            icon: Lock,
            accent: '#DC2626',
            iconBg: '#FEF2F2',
            iconBorder: '#FECACA',
            iconColor: '#DC2626',
            rawValue: summary.totalOnHold,
            isCurrency: true,
            subtitle: 'Pending resolution',
            fullSubtitle: 'Pending hold resolution'
          },
          {
            key: 'MULTI_PAYMENTS',
            label: 'Multi-Payments',
            icon: Layers,
            accent: '#4F46E5',
            iconBg: '#EEF2FF',
            iconBorder: '#C7D2FE',
            iconColor: '#4F46E5',
            value: (summary.multiPaymentCustomersCount || 0).toLocaleString(),
            isCurrency: false,
            subtitle: `${(summary.multiPaymentCount || 0).toLocaleString()} records`,
            fullSubtitle: `${(summary.multiPaymentCount || 0).toLocaleString()} payment records`,
            isActive: multiPaymentFilter
          }
        ];

        return (
          <div className="payment-control-summary-grid">
            {summaryCards.map((card) => {
              const IconComp = card.icon;
              const isHovered = hoveredCard === card.key;
              const isActive = card.isActive;

              return (
                <div
                  key={card.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSummaryModalCard(card.key)}
                  onMouseEnter={() => setHoveredCard(card.key)}
                  onMouseLeave={() => setHoveredCard(null)}
                  style={{
                    background: isHovered
                      ? '#FAFCFF'
                      : (isActive ? '#F8FAFF' : '#FFFFFF'),
                    border: isActive
                      ? '1.5px solid #007AFF'
                      : (isHovered ? '1.5px solid rgba(0, 122, 255, 0.4)' : '1px solid rgba(226, 232, 240, 0.75)'),
                    borderRadius: '24px',
                    padding: '1.25rem 1.35rem 1.15rem',
                    cursor: 'pointer',
                    transform: isHovered ? 'translateY(-2px)' : 'none',
                    boxShadow: isActive
                      ? '0 0 0 1px #007AFF, 0 8px 24px -4px rgba(0, 122, 255, 0.18)'
                      : (isHovered
                        ? '0 12px 28px -4px rgba(15, 23, 42, 0.08), 0 4px 10px -2px rgba(15, 23, 42, 0.03)'
                        : '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)'),
                    transition: 'all 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: '146px',
                    outline: 'none'
                  }}
                >
                  {/* Top: Header Label & Status Icon */}
                  <div>
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      marginBottom: '0.65rem'
                    }}>
                      <span style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        color: '#64748B',
                        textTransform: 'uppercase',
                        letterSpacing: '0.055em',
                        lineHeight: 1.2
                      }}>
                        {card.label}
                      </span>
                      <div style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '12px',
                        background: card.iconBg,
                        border: `1px solid ${card.iconBorder}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}>
                        <IconComp size={18} style={{ color: card.iconColor }} />
                      </div>
                    </div>

                    {/* Middle: Prominent KPI Value */}
                    <div style={{
                      minHeight: '2.2rem',
                      display: 'flex',
                      alignItems: 'center'
                    }}>
                      {card.isCurrency ? (
                        renderLkrKpi(card.rawValue)
                      ) : (
                        <div style={{
                          fontSize: '1.8rem',
                          fontWeight: 800,
                          color: '#0F172A',
                          lineHeight: 1.15,
                          letterSpacing: '-0.025em',
                          fontVariantNumeric: 'tabular-nums'
                        }}>
                          {card.value}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Bottom: Subtitle & Details Action */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: '0.65rem',
                    paddingTop: '0.6rem',
                    borderTop: '1px solid #F1F5F9',
                    gap: '0.4rem'
                  }}>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        color: '#64748B',
                        fontWeight: 500,
                        lineHeight: 1.25,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                      title={card.fullSubtitle || card.subtitle}
                    >
                      {card.subtitle}
                    </span>
                    <span style={{
                      fontSize: '0.72rem',
                      color: isHovered ? card.accent : '#2563EB',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.15rem',
                      flexShrink: 0,
                      transition: 'color 0.15s ease'
                    }}>
                      <span>Details</span>
                      <ChevronRight
                        size={12}
                        style={{
                          transform: isHovered ? 'translateX(2px)' : 'none',
                          transition: 'transform 0.18s ease'
                        }}
                      />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* ── 2. FILTER BAR & DIVISION CONTROLS ─────────────────────────── */}
      <div style={{
        background: '#FFFFFF',
        borderRadius: '24px',
        padding: '1.25rem 1.5rem',
        marginBottom: '1.5rem',
        border: '1px solid rgba(226, 232, 240, 0.75)',
        boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem'
      }}>
        {/* Upper Filter Row: Month, Division, Search */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.85rem' }}>
            {/* Billing Month Selector */}
            <CustomSelect
              label="Month"
              value={billingPeriod}
              onChange={(val) => { setBillingPeriod(val); setCurrentPage(0); }}
              options={monthOptions}
              icon={Calendar}
            />

            {/* Division Segmented Control Pills */}
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              background: '#F1F5F9',
              borderRadius: '9999px',
              padding: '3px',
              gap: '2px',
              border: '1px solid #E2E8F0'
            }}>
              <Building size={14} style={{ color: '#64748B', marginLeft: '0.5rem', marginRight: '0.2rem' }} />
              {DIVISIONS.map(div => {
                const isActive = division === div;
                return (
                  <button
                    key={div}
                    onClick={() => { setDivision(div); setCurrentPage(0); }}
                    style={{
                      background: isActive ? '#FFFFFF' : 'transparent',
                      border: 'none',
                      color: isActive ? '#007AFF' : '#64748B',
                      boxShadow: isActive ? '0 1px 4px rgba(15, 23, 42, 0.08)' : 'none',
                      padding: '0.35rem 0.85rem',
                      borderRadius: '9999px',
                      fontSize: '0.82rem',
                      fontWeight: isActive ? 700 : 500,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {div}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Box */}
          <div
            className="pcc-search-box"
            style={{
              display: 'flex',
              alignItems: 'center',
              background: '#FFFFFF',
              borderRadius: '9999px',
              padding: '0.4rem 1rem',
              border: searchFocused ? '1.5px solid #007AFF' : '1px solid #CBD5E1',
              boxShadow: searchFocused
                ? '0 0 0 3px rgba(0, 122, 255, 0.12)'
                : 'none',
              minWidth: '290px',
              height: '38px',
              transition: 'all 0.2s ease'
            }}
          >
            <Search
              size={15}
              className="pcc-search-icon"
              style={{
                color: searchFocused ? '#007AFF' : '#94A3B8',
                marginRight: '0.5rem',
                flexShrink: 0,
                transition: 'all 0.2s ease'
              }}
            />
            <input
              type="text"
              className="search-bar-input-override pcc-search-input"
              placeholder="Search Account No or Customer Name..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(0); }}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                boxShadow: 'none',
                color: '#0F172A',
                fontSize: '0.84rem',
                width: '100%',
                padding: 0
              }}
            />
            {searchQuery && (
              <X
                size={14}
                style={{
                  color: '#94A3B8',
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'color 0.2s ease'
                }}
                onClick={() => setSearchQuery('')}
              />
            )}
          </div>
        </div>

        {/* Lower Filter Row: Detailed Criteria Filters */}
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          paddingTop: '0.85rem',
          borderTop: '1px solid #F1F5F9'
        }}>
          {/* Left: Filter Pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#64748B', marginRight: '0.2rem' }}>
              <Filter size={13} />
              <span style={{ fontSize: '0.76rem', fontWeight: 700, letterSpacing: '0.02em', textTransform: 'uppercase' }}>Filters</span>
            </div>

            {/* Payment Status Filter */}
            <CustomSelect
              label="Payment"
              value={statusFilter}
              onChange={(val) => { setStatusFilter(val); setCurrentPage(0); }}
              options={paymentStatusOptions}
            />

            {/* Validation Status Filter */}
            <CustomSelect
              label="Validation"
              value={validationFilter}
              onChange={(val) => { setValidationFilter(val); setCurrentPage(0); }}
              options={validationOptions}
            />

            {/* Hold Reason Filter */}
            <CustomSelect
              label="Hold Reason"
              value={holdReasonFilter}
              onChange={(val) => { setHoldReasonFilter(val); setCurrentPage(0); }}
              options={holdReasonOptions}
            />

            {/* Net Type Filter */}
            <CustomSelect
              label="Net Type"
              value={netTypeFilter}
              onChange={(val) => { setNetTypeFilter(val); setCurrentPage(0); }}
              options={netTypeOptions}
            />

            {/* Multi-Payment Customers Filter Toggle */}
            <button
              onClick={() => { setMultiPaymentFilter(!multiPaymentFilter); setCurrentPage(0); }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                background: multiPaymentFilter ? 'rgba(88, 86, 214, 0.12)' : '#F8FAFC',
                border: multiPaymentFilter ? '1px solid #5856D6' : '1px solid #E2E8F0',
                color: multiPaymentFilter ? '#5856D6' : '#475569',
                padding: '0.3rem 0.85rem',
                borderRadius: '9999px',
                fontSize: '0.78rem',
                fontWeight: multiPaymentFilter ? 700 : 600,
                cursor: 'pointer',
                boxShadow: multiPaymentFilter ? '0 2px 8px rgba(88, 86, 214, 0.15)' : 'none',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap'
              }}
              title="Show only customers with multiple payment records (e.g. released hold payments + current cycle)"
            >
              <Layers size={13} style={{ color: multiPaymentFilter ? '#5856D6' : '#64748B' }} />
              <span>Multi-Payment ({summary.multiPaymentCustomersCount || 0})</span>
              {multiPaymentFilter && <Check size={12} style={{ color: '#5856D6' }} />}
            </button>
          </div>

          {/* Right: Reset Filters button */}
          <button
            onClick={handleResetFilters}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              background: (statusFilter !== 'ALL' || validationFilter !== 'ALL' || holdReasonFilter !== 'ALL' || netTypeFilter !== 'ALL' || multiPaymentFilter || division !== 'ALL' || billingPeriod !== 'ALL' || searchQuery) ? '#F1F5F9' : 'transparent',
              border: (statusFilter !== 'ALL' || validationFilter !== 'ALL' || holdReasonFilter !== 'ALL' || netTypeFilter !== 'ALL' || multiPaymentFilter || division !== 'ALL' || billingPeriod !== 'ALL' || searchQuery) ? '1px solid #CBD5E1' : '1px solid transparent',
              color: (statusFilter !== 'ALL' || validationFilter !== 'ALL' || holdReasonFilter !== 'ALL' || netTypeFilter !== 'ALL' || multiPaymentFilter || division !== 'ALL' || billingPeriod !== 'ALL' || searchQuery) ? '#1E293B' : '#94A3B8',
              borderRadius: '9999px',
              padding: '0.3rem 0.8rem',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              whiteSpace: 'nowrap'
            }}
            title="Reset all filters and search"
          >
            <RotateCcw size={12} />
            <span>Reset Filters</span>
          </button>
        </div>
      </div>

      {/* ── 3. WORKFLOW TABS (Apple Segmented Pill Slider) ──────────────── */}
      <div style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        backgroundColor: '#F1F5F9',
        padding: '4px',
        borderRadius: '9999px',
        border: '1px solid rgba(226, 232, 240, 0.8)',
        marginBottom: '1.5rem',
        overflowX: 'auto',
        maxWidth: '100%'
      }}>
        {/* Tab 1: ALL */}
        <button
          onClick={() => { setActiveTab('ALL'); setCurrentPage(0); }}
          style={{
            background: activeTab === 'ALL' ? '#FFFFFF' : 'transparent',
            border: 'none',
            color: activeTab === 'ALL' ? '#0F172A' : '#64748B',
            padding: '0.45rem 1rem',
            borderRadius: '9999px',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'ALL' ? 700 : 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            boxShadow: activeTab === 'ALL' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <User size={14} />
          <span>All Records ({summary.totalCustomers || summary.customerCount || 0})</span>
        </button>

        {/* Tab 2: READY */}
        <button
          onClick={() => { setActiveTab('READY'); setCurrentPage(0); }}
          style={{
            background: activeTab === 'READY' ? '#FFFFFF' : 'transparent',
            border: 'none',
            color: activeTab === 'READY' ? '#34C759' : '#64748B',
            padding: '0.45rem 1rem',
            borderRadius: '9999px',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'READY' ? 700 : 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            boxShadow: activeTab === 'READY' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <CheckCircle2 size={14} />
          <span>Payment Ready ({summary.paymentReadyCount})</span>
        </button>

        {/* Tab 3: ON_HOLD */}
        <button
          onClick={() => { setActiveTab('ON_HOLD'); setCurrentPage(0); }}
          style={{
            background: activeTab === 'ON_HOLD' ? '#FFFFFF' : 'transparent',
            border: 'none',
            color: activeTab === 'ON_HOLD' ? '#FF9500' : '#64748B',
            padding: '0.45rem 1rem',
            borderRadius: '9999px',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'ON_HOLD' ? 700 : 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            boxShadow: activeTab === 'ON_HOLD' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <AlertTriangle size={14} />
          <span>On Hold ({summary.onHoldCount})</span>
        </button>

        {/* Tab 4: REVIEW */}
        <button
          onClick={() => { setActiveTab('REVIEW'); setCurrentPage(0); }}
          style={{
            background: activeTab === 'REVIEW' ? '#FFFFFF' : 'transparent',
            border: 'none',
            color: activeTab === 'REVIEW' ? '#5856D6' : '#64748B',
            padding: '0.45rem 1rem',
            borderRadius: '9999px',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'REVIEW' ? 700 : 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            boxShadow: activeTab === 'REVIEW' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <Clock size={14} />
          <span>Requires Review ({summary.reviewCount})</span>
        </button>

        {/* Tab 5: BATCHES */}
        <button
          onClick={() => { setActiveTab('BATCHES'); setSelectedRecords(new Set()); }}
          style={{
            background: activeTab === 'BATCHES' ? '#FFFFFF' : 'transparent',
            border: 'none',
            color: activeTab === 'BATCHES' ? '#007AFF' : '#64748B',
            padding: '0.45rem 1rem',
            borderRadius: '9999px',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'BATCHES' ? 700 : 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            boxShadow: activeTab === 'BATCHES' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <Layers size={14} />
          <span>Payment Batches ({batches.length})</span>
        </button>

        {/* Tab 6: HISTORY */}
        <button
          onClick={() => { setActiveTab('HISTORY'); setSelectedRecords(new Set()); }}
          style={{
            background: activeTab === 'HISTORY' ? '#FFFFFF' : 'transparent',
            border: 'none',
            color: activeTab === 'HISTORY' ? '#34C759' : '#64748B',
            padding: '0.45rem 1rem',
            borderRadius: '9999px',
            fontSize: '0.82rem',
            fontWeight: activeTab === 'HISTORY' ? 700 : 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            boxShadow: activeTab === 'HISTORY' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <FileCheck2 size={14} />
          <span>Payment History</span>
        </button>
      </div>

      {/* ── 4. MAIN DATA TABLE (ALL, READY, ON_HOLD, REVIEW) ──────────── */}
      {activeTab !== 'BATCHES' && activeTab !== 'HISTORY' && (
        <div style={{ background: '#FFFFFF', borderRadius: '24px', border: '1px solid rgba(226, 232, 240, 0.75)', boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)', overflow: 'hidden', marginBottom: '3rem' }}>
          {/* Table Header Controls */}
          <div style={{
            padding: '0.85rem 1.25rem',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.82rem',
            color: 'var(--text-secondary)',
            flexWrap: 'wrap',
            gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <span>
                Showing {customersData.content.length > 0 ? (currentPage * pageSize + 1) : 0} to{' '}
                {Math.min((currentPage + 1) * pageSize, customersData.totalElements)} of {customersData.totalElements} customers
                {customersData.totalPaymentRecords ? ` • ${customersData.totalPaymentRecords} total payment obligations across months` : ''}
              </span>
              {selectedRecords.size > 0 && (
                <span style={{ color: '#10b981', fontWeight: 600, background: 'rgba(16, 185, 129, 0.12)', padding: '0.2rem 0.6rem', borderRadius: '4px' }}>
                  {selectedRecords.size} payment obligation(s) selected for batch
                </span>
              )}
            </div>

            {/* Quick Actions in Table Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                onClick={expandAllCustomers}
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                  padding: '0.35rem 0.75rem',
                  borderRadius: '6px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Expand All
              </button>
              <button
                onClick={collapseAllCustomers}
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-secondary)',
                  padding: '0.35rem 0.75rem',
                  borderRadius: '6px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Collapse All
              </button>
            </div>
          </div>

          {/* Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.81rem', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)', textTransform: 'uppercase', fontSize: '0.70rem', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '0.45rem 0.4rem', width: '32px' }}>
                    <input
                      type="checkbox"
                      checked={
                        customersData.content.length > 0 &&
                        customersData.content.some(c => (c.payments || [c]).some(p => p.paymentStatus === 'READY' || p.isEligible)) &&
                        customersData.content.every(c => {
                          const readyP = (c.payments || [c]).filter(p => p.paymentStatus === 'READY' || p.isEligible);
                          return readyP.length === 0 || readyP.every(p => selectedRecords.has(p.recordKey || p.accountNo));
                        })
                      }
                      onChange={selectAllEligibleVisible}
                      title="Select all PAYMENT READY records on this page"
                      style={{ cursor: 'pointer', accentColor: '#10b981' }}
                    />
                  </th>
                  <th style={{ padding: '0.45rem 0.2rem', width: '26px' }}></th>
                  <th style={{ padding: '0.45rem 0.5rem', width: '105px' }}>Account No</th>
                  <th style={{ padding: '0.45rem 0.5rem', minWidth: '135px', maxWidth: '180px' }}>Customer Name</th>
                  <th style={{ padding: '0.45rem 0.5rem', width: '95px' }}>Net Type</th>
                  <th style={{ padding: '0.45rem 0.5rem', width: '125px' }}>Obligations</th>
                  <th style={{ padding: '0.45rem 0.5rem', textAlign: 'center', width: '125px' }}>Customer Status</th>
                  <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right', width: '95px' }}>Total Pending</th>
                  <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right', width: '95px' }}>Ready Amount</th>
                  <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right', width: '90px' }}>On Hold</th>
                  <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right', width: '95px' }}>Total Payable</th>
                  <th style={{ padding: '0.45rem 0.5rem', textAlign: 'center', width: '85px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={12} style={{ padding: '3.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                      <RefreshCw size={26} className="animate-spin" style={{ margin: '0 auto 0.75rem', color: 'var(--primary)' }} />
                      <div style={{ fontWeight: 600 }}>Loading customer-level payment records...</div>
                    </td>
                  </tr>
                ) : customersData.content.length === 0 ? (
                  <tr>
                    <td colSpan={12} style={{ padding: '3.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                      <HelpCircle size={36} style={{ margin: '0 auto 0.75rem', opacity: 0.4 }} />
                      <div style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-secondary)' }}>No Customer Payment Records Found</div>
                      <div style={{ fontSize: '0.82rem', marginTop: '0.35rem' }}>
                        No records match the chosen month, division, or filter criteria. Try selecting "All Approved Months" or resetting filters.
                      </div>
                    </td>
                  </tr>
                ) : (
                  customersData.content.map((row, idx) => {
                    const isExpanded = expandedCustomers.has(row.accountNo);
                    const pList = Array.isArray(row.payments) && row.payments.length > 0 ? row.payments : [row];
                    const readyPayments = pList.filter(p => p.paymentStatus === 'READY' || p.isEligible);
                    const hasReady = readyPayments.length > 0;
                    const isFullySelected = hasReady && readyPayments.every(p => selectedRecords.has(p.recordKey || p.accountNo));
                    const isPartiallySelected = hasReady && !isFullySelected && readyPayments.some(p => selectedRecords.has(p.recordKey || p.accountNo));
                    const status = row.customerPaymentStatus || row.paymentStatus || 'ON HOLD';

                    const isStatusReady = status === 'READY FOR PAYMENT' || status === 'READY';
                    const isStatusPartial = status === 'PARTIALLY READY';
                    const isStatusHold = status === 'ON HOLD';
                    const isStatusProcessing = status === 'PROCESSING';
                    const isStatusPaid = status === 'PAID';

                    return (
                      <React.Fragment key={row.accountNo || `cust-${idx}`}>
                        {/* ── Customer Summary Row ──────────────────────── */}
                        <tr
                          style={{
                            borderBottom: isExpanded ? 'none' : '1px solid var(--border-color)',
                            background: isFullySelected
                              ? 'rgba(16, 185, 129, 0.06)'
                              : (isExpanded ? 'rgba(59, 130, 246, 0.04)' : 'transparent'),
                            borderLeft: isStatusReady
                              ? '4px solid #10b981'
                              : isStatusPartial
                                ? '4px solid #fbbf24'
                                : isStatusPaid
                                  ? '4px solid #059669'
                                  : '4px solid #f87171',
                            transition: 'background 0.15s ease'
                          }}
                        >
                          {/* Checkbox (Batch Selection across ready records) */}
                          <td style={{ padding: '0.38rem 0.4rem' }}>
                            <input
                              type="checkbox"
                              checked={isFullySelected}
                              ref={el => { if (el) el.indeterminate = isPartiallySelected; }}
                              disabled={!hasReady}
                              onChange={() => toggleSelectCustomer(row)}
                              title={hasReady ? `Select all ${readyPayments.length} ready payment(s) for customer ${row.accountNo}` : 'No READY records for this customer'}
                              style={{ cursor: hasReady ? 'pointer' : 'not-allowed', accentColor: '#10b981', opacity: hasReady ? 1 : 0.3 }}
                            />
                          </td>

                          {/* Caret / Expand Toggle */}
                          <td style={{ padding: '0.38rem 0.2rem', textAlign: 'center' }}>
                            <button
                              onClick={() => toggleExpandCustomer(row.accountNo)}
                              title={isExpanded ? 'Collapse payment obligations' : `Expand ${row.paymentRecordsCount || pList.length} payment obligation(s)`}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: isExpanded ? '#2563eb' : 'var(--text-muted)',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '0.12rem',
                                borderRadius: '4px'
                              }}
                            >
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          </td>

                          {/* Account No */}
                          <td style={{ padding: '0.38rem 0.5rem', fontFamily: 'monospace', fontWeight: 700, fontSize: '0.81rem' }}>
                            <span
                              onClick={() => navigate(`/customers?accountNo=${row.accountNo}&tab=payment`)}
                              title="Open Customer 360 in Directory"
                              style={{ color: '#0284c7', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: '3px' }}
                            >
                              {row.accountNo}
                            </span>
                          </td>

                          {/* Customer Name */}
                          <td style={{ padding: '0.38rem 0.5rem', maxWidth: '180px' }}>
                            <div
                              style={{
                                fontWeight: 600,
                                color: 'var(--text-primary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontSize: '0.81rem'
                              }}
                              title={row.customerName || row.masterName || '—'}
                            >
                              {row.customerName || row.masterName || '—'}
                            </div>
                          </td>

                          {/* Net Type */}
                          <td style={{ padding: '0.38rem 0.5rem', color: 'var(--text-secondary)' }}>
                            <span style={{
                              display: 'inline-block',
                              padding: '0.12rem 0.4rem',
                              borderRadius: '4px',
                              background: '#F1F5F9',
                              border: '1px solid #E2E8F0',
                              fontSize: '0.71rem',
                              fontWeight: 500,
                              whiteSpace: 'nowrap'
                            }}>
                              {row.solarType || row.masterNetType || '—'}
                            </span>
                          </td>

                          {/* Obligations count badge */}
                          <td style={{ padding: '0.38rem 0.5rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}>
                              <span
                                onClick={() => toggleExpandCustomer(row.accountNo)}
                                title="Click to view all monthly obligations"
                                style={{
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.2rem',
                                  padding: '0.12rem 0.4rem',
                                  borderRadius: '5px',
                                  fontSize: '0.71rem',
                                  fontWeight: 700,
                                  background: 'rgba(99, 102, 241, 0.1)',
                                  color: '#4f46e5',
                                  border: '1px solid rgba(99, 102, 241, 0.25)'
                                }}
                              >
                                <Layers size={10} />
                                <span>{row.paymentRecordsCount || pList.length} Records</span>
                              </span>
                              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                                <span style={{ color: '#059669', fontWeight: 600 }}>{row.readyRecordsCount ?? readyPayments.length} Ready</span>
                              </span>
                            </div>
                          </td>

                          {/* Customer Payment Status */}
                          <td style={{ padding: '0.38rem 0.5rem', textAlign: 'center' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.2rem',
                              padding: '0.15rem 0.5rem',
                              borderRadius: '999px',
                              fontSize: '0.68rem',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                              background: isStatusReady
                                ? 'rgba(16, 185, 129, 0.12)'
                                : isStatusPartial
                                  ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.15), rgba(99, 102, 241, 0.15))'
                                  : isStatusPaid
                                    ? 'rgba(16, 185, 129, 0.2)'
                                    : isStatusProcessing
                                      ? 'rgba(6, 182, 212, 0.12)'
                                      : 'rgba(245, 158, 11, 0.12)',
                              color: isStatusReady || isStatusPaid
                                ? '#059669'
                                : isStatusPartial
                                  ? '#d97706'
                                  : isStatusProcessing
                                    ? '#0284c7'
                                    : '#dc2626',
                              border: `1px solid ${
                                isStatusReady || isStatusPaid
                                  ? 'rgba(16, 185, 129, 0.3)'
                                  : isStatusPartial
                                    ? 'rgba(245, 158, 11, 0.35)'
                                    : 'rgba(245, 158, 11, 0.25)'
                              }`
                            }}>
                              {isStatusReady ? <CheckCircle2 size={10} /> : isStatusPartial ? <AlertTriangle size={10} /> : isStatusPaid ? <Check size={10} /> : <Lock size={10} />}
                              <span>{status}</span>
                            </span>
                          </td>

                          {/* Total Pending Amount */}
                          <td style={{ padding: '0.38rem 0.5rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 600, fontSize: '0.80rem', color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                            {formatLKR(row.totalPendingAmount ?? row.totalPayableAmount ?? row.totalPayable)}
                          </td>

                          {/* Ready Amount */}
                          <td style={{ padding: '0.38rem 0.5rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, fontSize: '0.80rem', color: '#059669', whiteSpace: 'nowrap' }}>
                            {formatLKR(row.totalReadyAmount ?? row.readyAmount ?? (isStatusReady ? row.totalPayable : 0))}
                          </td>

                          {/* On Hold Amount */}
                          <td style={{ padding: '0.38rem 0.5rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, fontSize: '0.80rem', color: Number(row.totalOnHoldAmount ?? row.onHoldAmount) > 0 ? '#d97706' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                            {formatLKR(row.totalOnHoldAmount ?? row.onHoldAmount ?? (isStatusHold ? row.totalPayable : 0))}
                          </td>

                          {/* Total Payable */}
                          <td style={{ padding: '0.38rem 0.5rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, fontSize: '0.80rem', color: '#0284c7', whiteSpace: 'nowrap' }}>
                            {formatLKR(row.totalPayableAmount ?? row.totalPayable)}
                          </td>

                          {/* Actions Dropdown Button */}
                          <td style={{ padding: '0.38rem 0.5rem', textAlign: 'center', whiteSpace: 'nowrap', position: 'relative' }}>
                            <div className="action-dropdown-container" style={{ position: 'relative', display: 'inline-block' }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveDropdownAccount(activeDropdownAccount === row.accountNo ? null : row.accountNo);
                                }}
                                title="Open Actions menu"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.2rem',
                                  background: activeDropdownAccount === row.accountNo ? '#E2E8F0' : '#FFFFFF',
                                  border: '1px solid #CBD5E1',
                                  borderRadius: '5px',
                                  padding: '0.2rem 0.45rem',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  color: '#1E293B',
                                  cursor: 'pointer',
                                  boxShadow: activeDropdownAccount === row.accountNo ? '0 0 0 2px rgba(59, 130, 246, 0.2)' : '0 1px 2px rgba(0,0,0,0.04)',
                                  transition: 'all 0.15s ease'
                                }}
                              >
                                <span>Actions</span>
                                <ChevronDown
                                  size={11}
                                  style={{
                                    transform: activeDropdownAccount === row.accountNo ? 'rotate(180deg)' : 'none',
                                    transition: 'transform 0.15s ease',
                                    color: '#64748B'
                                  }}
                                />
                              </button>

                              {/* Dropdown Menu Popover */}
                              {activeDropdownAccount === row.accountNo && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    position: 'absolute',
                                    right: 0,
                                    top: idx >= Math.max(0, customersData.content.length - 3) ? 'auto' : 'calc(100% + 4px)',
                                    bottom: idx >= Math.max(0, customersData.content.length - 3) ? 'calc(100% + 4px)' : 'auto',
                                    background: '#FFFFFF',
                                    border: '1px solid #E2E8F0',
                                    borderRadius: '8px',
                                    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                                    minWidth: '165px',
                                    zIndex: 1000,
                                    padding: '0.3rem',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '2px',
                                    textAlign: 'left'
                                  }}
                                >
                                  {/* Option 1: Expand/Collapse Obligations */}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      toggleExpandCustomer(row.accountNo);
                                      setActiveDropdownAccount(null);
                                    }}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '0.45rem',
                                      width: '100%',
                                      padding: '0.4rem 0.6rem',
                                      background: 'transparent',
                                      border: 'none',
                                      borderRadius: '5px',
                                      fontSize: '0.73rem',
                                      fontWeight: 500,
                                      color: '#1E293B',
                                      cursor: 'pointer',
                                      textAlign: 'left'
                                    }}
                                    onMouseEnter={(e) => e.currentTarget.style.background = '#F1F5F9'}
                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                  >
                                    <Layers size={13} style={{ color: '#6366f1' }} />
                                    <span>{isExpanded ? 'Hide Obligations' : 'View Obligations'}</span>
                                  </button>

                                  {/* Option 2: Hold Account (Admin or Officer - only if not already on hold and has ready records) */}
                                  {!isStatusPaid && !isStatusHold && hasReady && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveDropdownAccount(null);
                                        handleToggleHold(row.accountNo, false, row.billingMonth);
                                      }}
                                      title="Place this account on payment hold"
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.45rem',
                                        width: '100%',
                                        padding: '0.4rem 0.6rem',
                                        background: 'transparent',
                                        border: 'none',
                                        borderRadius: '5px',
                                        fontSize: '0.73rem',
                                        fontWeight: 600,
                                        color: '#DC2626',
                                        cursor: 'pointer',
                                        textAlign: 'left'
                                      }}
                                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.08)'}
                                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                    >
                                      <Lock size={13} style={{ color: '#DC2626' }} />
                                      <span>Hold Account</span>
                                    </button>
                                  )}

                                  {/* Option 3: Release Payments (if on hold / partial) */}
                                  {(isStatusPartial || isStatusHold || (row.onHoldRecordsCount > 0)) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleReleaseCustomerPayments(row.accountNo);
                                        setActiveDropdownAccount(null);
                                      }}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.45rem',
                                        width: '100%',
                                        padding: '0.4rem 0.6rem',
                                        background: 'transparent',
                                        border: 'none',
                                        borderRadius: '5px',
                                        fontSize: '0.73rem',
                                        fontWeight: 600,
                                        color: '#059669',
                                        cursor: 'pointer',
                                        textAlign: 'left'
                                      }}
                                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(16, 185, 129, 0.08)'}
                                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                    >
                                      <Unlock size={13} style={{ color: '#059669' }} />
                                      <span>Release Payments</span>
                                    </button>
                                  )}

                                  {/* Option 3: Customer 360 Dossier */}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      openCustomerDetails(row.accountNo, row.billingMonth, 'overview');
                                      setActiveDropdownAccount(null);
                                    }}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '0.45rem',
                                      width: '100%',
                                      padding: '0.4rem 0.6rem',
                                      background: 'transparent',
                                      border: 'none',
                                      borderRadius: '5px',
                                      fontSize: '0.73rem',
                                      fontWeight: 500,
                                      color: '#1E293B',
                                      cursor: 'pointer',
                                      textAlign: 'left'
                                    }}
                                    onMouseEnter={(e) => e.currentTarget.style.background = '#F1F5F9'}
                                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                                  >
                                    <Eye size={13} style={{ color: '#0284c7' }} />
                                    <span>Customer 360 Dossier</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>

                        {/* ── Expanded Nested Payment Obligations Sub-Table ─ */}
                        {isExpanded && (
                          <tr style={{ background: '#F8FAFC', borderBottom: '2px solid var(--border)' }}>
                            <td colSpan={12} style={{ padding: '0.65rem 1rem 1rem 2rem' }}>
                              <div style={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border)', overflow: 'hidden', boxShadow: 'var(--shadow-sm)' }}>
                                <div style={{ padding: '0.5rem 0.85rem', background: '#F1F5F9', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                    <Layers size={13} style={{ color: 'var(--primary)' }} />
                                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                      Payment Obligations for Customer: <strong style={{ color: 'var(--primary)' }}>{row.accountNo}</strong> — {row.customerName || row.masterName}
                                    </span>
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                      ({pList.length} historical & current payment obligations)
                                    </span>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: '0.74rem' }}>
                                    <span style={{ color: 'var(--text-muted)' }}>Total Pending: <strong style={{ color: 'var(--text-primary)' }}>{formatLKR(row.totalPendingAmount || row.totalPayableAmount)}</strong></span>
                                    <span style={{ color: '#059669' }}>Ready: <strong>{formatLKR(row.totalReadyAmount)}</strong></span>
                                    <span style={{ color: '#D97706' }}>On Hold: <strong>{formatLKR(row.totalOnHoldAmount)}</strong></span>
                                  </div>
                                </div>

                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem', textAlign: 'left' }}>
                                  <thead>
                                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)', fontSize: '0.69rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                      <th style={{ padding: '0.4rem 0.6rem', width: '36px' }}>[ ]</th>
                                      <th style={{ padding: '0.4rem 0.6rem' }}>Obligation #</th>
                                      <th style={{ padding: '0.4rem 0.6rem' }}>Billing Month</th>
                                      <th style={{ padding: '0.4rem 0.6rem' }}>Billing Period</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'right' }}>Current Payment</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'right' }}>Bill Set-Off</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'right' }}>Retention</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'right' }}>Outstanding</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'right' }}>Payment Settled</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'right' }}>Stamp Duty</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'right' }}>Amount Payable</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'center' }}>Record Status</th>
                                      <th style={{ padding: '0.4rem 0.6rem' }}>Hold Status & Reason</th>
                                      <th style={{ padding: '0.4rem 0.6rem', textAlign: 'center' }}>Action</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {pList.map((p, pIdx) => {
                                      const pKey = p.recordKey || `${row.accountNo}-${p.billingMonth || pIdx}`;
                                      const isPReady = p.paymentStatus === 'READY' || p.isEligible;
                                      const isPSelected = selectedRecords.has(pKey);
                                      const isPHold = p.paymentStatus === 'ON_HOLD' || p.paymentStatus === 'REVIEW';

                                      return (
                                        <tr
                                          key={pKey}
                                          style={{
                                            borderBottom: pIdx < pList.length - 1 ? '1px solid #F1F5F9' : 'none',
                                            background: isPSelected ? 'rgba(16, 185, 129, 0.06)' : 'transparent'
                                          }}
                                        >
                                          {/* Individual Checkbox */}
                                          <td style={{ padding: '0.38rem 0.6rem' }}>
                                            <input
                                              type="checkbox"
                                              checked={isPSelected}
                                              disabled={!isPReady}
                                              onChange={() => toggleSelectRecord(pKey, isPReady, row.accountNo)}
                                              title={isPReady ? 'Select for payment batch' : 'Only READY records can enter payment batch'}
                                              style={{ cursor: isPReady ? 'pointer' : 'not-allowed', accentColor: '#10b981', opacity: isPReady ? 1 : 0.3 }}
                                            />
                                          </td>

                                          {/* Obligation Number */}
                                          <td style={{ padding: '0.38rem 0.6rem', fontWeight: 600, color: '#4f46e5' }}>
                                            Payment {pIdx + 1} of {pList.length}
                                          </td>

                                          {/* Billing Month */}
                                          <td style={{ padding: '0.38rem 0.6rem', fontWeight: 700, color: '#0284c7' }}>
                                            {p.billingMonth || '—'}
                                          </td>

                                          {/* Billing Period */}
                                          <td style={{ padding: '0.38rem 0.6rem', color: 'var(--text-secondary)' }}>
                                            {p.billingPeriod || p.billingMonth || '—'}
                                          </td>

                                          {/* Current Payment */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'right', fontFamily: 'monospace', color: 'var(--text-primary)' }}>
                                            {formatLKR(p.currentPayment)}
                                          </td>

                                          {/* Bill Set-Off */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'right', fontFamily: 'monospace', color: 'var(--text-muted)' }}>
                                            {formatLKR(p.billSetOff)}
                                          </td>

                                          {/* Retention */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'right', fontFamily: 'monospace', color: 'var(--text-muted)' }}>
                                            {formatLKR(p.retentionMoney)}
                                          </td>

                                          {/* Outstanding */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'right', fontFamily: 'monospace', color: Number(p.outstandingBalance) > 0 ? '#dc2626' : 'var(--text-muted)' }}>
                                            {formatLKR(p.outstandingBalance)}
                                          </td>

                                          {/* Payment Settled */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: 'var(--text-primary)' }}>
                                            {formatLKR(p.totalPayable)}
                                          </td>

                                          {/* Stamp Duty */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#dc2626' }}>
                                            {formatLKR(p.stampDuty != null ? p.stampDuty : (Number(p.totalPayable) >= 25000 ? 25 : 0))}
                                          </td>

                                          {/* Amount Payable */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#059669' }}>
                                            {formatLKR(p.amountPayable != null ? p.amountPayable : (Number(p.totalPayable) >= 25000 ? Math.max(0, Number(p.totalPayable) - 25) : Number(p.totalPayable)))}
                                          </td>

                                          {/* Record Status Badge */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'center' }}>
                                            <span style={{
                                              padding: '0.15rem 0.45rem',
                                              borderRadius: '999px',
                                              fontSize: '0.68rem',
                                              fontWeight: 800,
                                              background: p.paymentStatus === 'READY'
                                                ? 'rgba(16, 185, 129, 0.12)'
                                                : p.paymentStatus === 'PAID'
                                                  ? 'rgba(16, 185, 129, 0.2)'
                                                  : p.paymentStatus === 'PROCESSING'
                                                    ? 'rgba(6, 182, 212, 0.12)'
                                                    : 'rgba(245, 158, 11, 0.12)',
                                              color: p.paymentStatus === 'READY' || p.paymentStatus === 'PAID'
                                                ? '#059669'
                                                : p.paymentStatus === 'PROCESSING'
                                                  ? '#0284c7'
                                                  : '#d97706',
                                              border: `1px solid ${p.paymentStatus === 'READY' ? 'rgba(16, 185, 129, 0.3)' : 'rgba(245, 158, 11, 0.3)'}`
                                            }}>
                                              {p.paymentStatus || 'ON_HOLD'}
                                            </span>
                                          </td>

                                          {/* Hold Status & Diagnostics */}
                                          <td style={{ padding: '0.38rem 0.6rem', maxWidth: '240px' }}>
                                            {isPReady ? (
                                              <span style={{ color: '#059669', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem' }}>
                                                <CheckCircle2 size={11} /> Eligible for Payment
                                              </span>
                                            ) : p.paymentStatus === 'PAID' ? (
                                              <span style={{ color: '#059669', fontWeight: 600, fontSize: '0.72rem' }}>Settled</span>
                                            ) : (
                                              <div style={{ fontSize: '0.72rem' }}>
                                                {p.mismatches && p.mismatches.length > 0 ? (
                                                  <span style={{ color: '#dc2626', fontWeight: 700 }}>
                                                    Mismatch: {p.mismatches.map(m => m.field).join(', ')}
                                                  </span>
                                                ) : p.missingFields && p.missingFields.length > 0 ? (
                                                  <span style={{ color: '#D97706', fontWeight: 700 }}>
                                                    Missing: {p.missingFields.slice(0, 2).join(', ')}
                                                  </span>
                                                ) : (
                                                  <span style={{ color: '#D97706', fontWeight: 600 }}>
                                                    {p.holdStatus || (p.holdReasons && p.holdReasons.length > 0 ? p.holdReasons[0] : 'ON HOLD')}
                                                  </span>
                                                )}
                                              </div>
                                            )}
                                          </td>

                                          {/* Action button */}
                                          <td style={{ padding: '0.38rem 0.6rem', textAlign: 'center', whiteSpace: 'nowrap' }}>
                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                              <button
                                                onClick={() => openCustomerDetails(row.accountNo, p.billingMonth, isPHold ? 'resolve' : 'overview', pKey)}
                                                style={{
                                                  background: isPHold ? 'rgba(245, 158, 11, 0.12)' : '#F8FAFC',
                                                  border: isPHold ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid var(--border-color)',
                                                  color: isPHold ? '#d97706' : 'var(--text-primary)',
                                                  padding: '0.18rem 0.45rem',
                                                  borderRadius: '4px',
                                                  fontSize: '0.71rem',
                                                  fontWeight: 600,
                                                  cursor: 'pointer',
                                                  display: 'inline-flex',
                                                  alignItems: 'center',
                                                  gap: '0.2rem'
                                                }}
                                              >
                                                {isPHold ? <Wrench size={10} /> : <Eye size={10} />}
                                                <span>{isPHold ? 'Resolve' : 'Inspect'}</span>
                                              </button>

                                              {isPReady && (
                                                <button
                                                  onClick={() => handleToggleHold(row.accountNo, false, p.billingMonth, pKey)}
                                                  title={`Hold payment obligation for ${p.billingMonth || 'month'}`}
                                                  style={{
                                                    background: 'rgba(239, 68, 68, 0.08)',
                                                    border: '1px solid rgba(239, 68, 68, 0.25)',
                                                    color: '#dc2626',
                                                    padding: '0.18rem 0.45rem',
                                                    borderRadius: '4px',
                                                    fontSize: '0.71rem',
                                                    fontWeight: 600,
                                                    cursor: 'pointer',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    gap: '0.2rem'
                                                  }}
                                                >
                                                  <Lock size={10} />
                                                  <span>Hold</span>
                                                </button>
                                              )}
                                            </div>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div style={{
            padding: '0.85rem 1.25rem',
            borderTop: '1px solid var(--border-color)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.82rem',
            color: 'var(--text-secondary)',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              Showing {customersData.content.length > 0 ? (currentPage * pageSize + 1) : 0} to{' '}
              {Math.min((currentPage + 1) * pageSize, customersData.totalElements)} of {customersData.totalElements.toLocaleString()} customers
              {customersData.totalPages > 1 && (
                <span style={{ marginLeft: '0.5rem', color: 'var(--text-muted)' }}>
                  (Page {currentPage + 1} of {customersData.totalPages})
                </span>
              )}
            </div>

            {(customersData.totalPages || 1) > 1 ? (
              <div className="pagination" style={{ margin: 0 }}>
                <button
                  className="pagination-btn"
                  onClick={() => setCurrentPage(p => Math.max(0, p - 1))}
                  disabled={currentPage === 0 || loading}
                >
                  <ChevronLeft size={16} />
                </button>

                {getPageNumbers().map((item, idx) => {
                  if (item === 'ellipsis-left' || item === 'ellipsis-right') {
                    return (
                      <span
                        key={`ellipsis-${idx}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '0 0.5rem',
                          color: 'var(--text-secondary)',
                          fontSize: '0.9rem',
                          fontWeight: 600
                        }}
                      >
                        ...
                      </span>
                    );
                  }

                  const pageNum = item;
                  return (
                    <button
                      key={pageNum}
                      className={`pagination-btn ${currentPage === pageNum ? 'active' : ''}`}
                      onClick={() => setCurrentPage(pageNum)}
                      disabled={loading}
                    >
                      {pageNum + 1}
                    </button>
                  );
                })}

                <button
                  className="pagination-btn"
                  onClick={() => setCurrentPage(p => Math.min(p + 1, (customersData.totalPages || 1) - 1))}
                  disabled={currentPage >= (customersData.totalPages - 1) || loading}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            ) : <div />}

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(0);
                }}
                style={{
                  appearance: 'auto',
                  padding: '0.25rem 0.5rem',
                  fontSize: '0.8rem',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                }}
              >
                {[10, 15, 25, 50].map((sz) => (
                  <option key={sz} value={sz}>{sz}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* ── 5. PAYMENT BATCHES TAB ────────────────────────────────────── */}
      {activeTab === 'BATCHES' && (
        <div style={{ background: '#FFFFFF', borderRadius: '12px', border: '1px solid var(--border-color)', padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                Official Payment Batches & Supervisor Approval
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0' }}>
                Only verified PAYMENT READY customers enter official batches for authorization and bank export.
              </p>
            </div>
            <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Total Batches: <strong style={{ color: '#38bdf8' }}>{batches.length}</strong>
            </div>
          </div>

          {batches.length === 0 ? (
            <div style={{ padding: '3.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
              <Layers size={40} style={{ margin: '0 auto 0.75rem', opacity: 0.35 }} />
              <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-secondary)' }}>No Payment Batches Created Yet</div>
              <div style={{ fontSize: '0.84rem', marginTop: '0.35rem' }}>
                Switch to the "Payment Ready" tab, select eligible accounts, and click "Create Payment Batch".
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '1.25rem' }}>
              {batches.map(batch => {
                const getStatusColor = (s) => {
                  switch (s) {
                    case 'READY': return { bg: 'rgba(59,130,246,0.15)', text: '#60a5fa', border: 'rgba(59,130,246,0.3)' };
                    case 'SUBMITTED': return { bg: 'rgba(245,158,11,0.15)', text: '#fbbf24', border: 'rgba(245,158,11,0.3)' };
                    case 'UNDER_REVIEW': return { bg: 'rgba(168,85,247,0.15)', text: '#c084fc', border: 'rgba(168,85,247,0.3)' };
                    case 'APPROVED': return { bg: 'rgba(16,185,129,0.15)', text: '#34d399', border: 'rgba(16,185,129,0.3)' };
                    case 'PAYMENT_PROCESSED': return { bg: 'rgba(6,182,212,0.15)', text: '#38bdf8', border: 'rgba(6,182,212,0.3)' };
                    case 'PAID': return { bg: 'rgba(16,185,129,0.25)', text: '#10b981', border: 'rgba(16,185,129,0.45)' };
                    case 'REJECTED': return { bg: 'rgba(239,68,68,0.15)', text: '#f87171', border: 'rgba(239,68,68,0.3)' };
                    default: return { bg: 'rgba(255,255,255,0.08)', text: 'var(--text-secondary)', border: 'var(--border-color)' };
                  }
                };
                const sc = getStatusColor(batch.status);

                return (
                  <div
                    key={batch.id}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      padding: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '1rem'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                        <div>
                          <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'monospace' }}>
                            {batch.batchNumber}
                          </div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                            Period: <strong style={{ color: '#38bdf8' }}>{batch.billingPeriod}</strong> • Division: {batch.division}
                          </div>
                        </div>
                        <span style={{
                          padding: '0.25rem 0.65rem',
                          borderRadius: '999px',
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          background: sc.bg,
                          color: sc.text,
                          border: `1px solid ${sc.border}`
                        }}>
                          {batch.status}
                        </span>
                      </div>

                      {/* Batch Financials */}
                      <div style={{ background: 'rgba(0,0,0,0.25)', padding: '0.85rem', borderRadius: '8px', marginBottom: '0.75rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: '0.35rem' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Customer Count:</span>
                          <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{batch.customerCount}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: '0.35rem' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Total Payable:</span>
                          <span style={{ fontWeight: 800, color: '#10b981', fontFamily: 'monospace' }}>{formatLKR(batch.totalPayableAmount)}</span>
                        </div>
                        {batch.approvedAmount > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: '0.35rem' }}>
                            <span style={{ color: 'var(--text-secondary)' }}>Approved Amount:</span>
                            <span style={{ fontWeight: 800, color: '#38bdf8', fontFamily: 'monospace' }}>{formatLKR(batch.approvedAmount)}</span>
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-muted)', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '0.35rem', marginTop: '0.35rem' }}>
                          <span>Created By: {batch.createdBy || 'System'}</span>
                          <span>{batch.createdDate ? new Date(batch.createdDate).toLocaleDateString() : '—'}</span>
                        </div>
                      </div>

                      {batch.rejectionReason && (
                        <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)', padding: '0.65rem', borderRadius: '6px', fontSize: '0.78rem', color: '#f87171', marginBottom: '0.75rem' }}>
                          <strong>Rejection Reason:</strong> {batch.rejectionReason}
                        </div>
                      )}
                    </div>

                    {/* Batch Actions Toolbar */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
                      <button
                        onClick={() => openBatchDetails(batch.id)}
                        style={{
                          background: 'rgba(255,255,255,0.06)',
                          border: '1px solid var(--border-color)',
                          color: 'var(--text-primary)',
                          padding: '0.4rem 0.75rem',
                          borderRadius: '6px',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        View Items ({batch.customerCount})
                      </button>

                      {batch.status === 'READY' && (
                        <button
                          onClick={() => handleBatchTransition(batch.id, 'SUBMIT')}
                          style={{
                            background: 'rgba(59,130,246,0.15)',
                            border: '1px solid rgba(59,130,246,0.3)',
                            color: '#3B7EF6',
                            padding: '0.4rem 0.75rem',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          Submit Batch
                        </button>
                      )}

                      {batch.status === 'SUBMITTED' && isAdmin && (
                        <button
                          onClick={() => handleBatchTransition(batch.id, 'REVIEW')}
                          style={{
                            background: 'rgba(168,85,247,0.15)',
                            border: '1px solid rgba(168,85,247,0.3)',
                            color: '#c084fc',
                            padding: '0.4rem 0.75rem',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          Start Review
                        </button>
                      )}

                      {(batch.status === 'SUBMITTED' || batch.status === 'UNDER_REVIEW') && isAdmin && (
                        <>
                          <button
                            onClick={() => handleBatchTransition(batch.id, 'APPROVE')}
                            style={{
                              background: 'rgba(16,185,129,0.15)',
                              border: '1px solid rgba(16,185,129,0.3)',
                              color: '#10b981',
                              padding: '0.4rem 0.75rem',
                              borderRadius: '6px',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleBatchTransition(batch.id, 'REJECT')}
                            style={{
                              background: 'rgba(239,68,68,0.15)',
                              border: '1px solid rgba(239,68,68,0.3)',
                              color: '#f87171',
                              padding: '0.4rem 0.75rem',
                              borderRadius: '6px',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Reject
                          </button>
                        </>
                      )}

                      {batch.status === 'REJECTED' && (
                        <button
                          onClick={() => handleBatchTransition(batch.id, 'CORRECT')}
                          style={{
                            background: 'rgba(245,158,11,0.15)',
                            border: '1px solid rgba(245,158,11,0.3)',
                            color: '#D97706',
                            padding: '0.4rem 0.75rem',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          Send to Correction
                        </button>
                      )}

                      {batch.status === 'APPROVED' && (
                        <button
                          onClick={() => handleBatchTransition(batch.id, 'PROCESS')}
                          style={{
                            background: 'rgba(6,182,212,0.15)',
                            border: '1px solid rgba(6,182,212,0.3)',
                            color: '#38bdf8',
                            padding: '0.4rem 0.75rem',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          Process Payment
                        </button>
                      )}

                      {batch.status === 'PAYMENT_PROCESSED' && (
                        <button
                          onClick={() => handleBatchTransition(batch.id, 'COMPLETE')}
                          style={{
                            background: 'rgba(16,185,129,0.2)',
                            border: '1px solid rgba(16,185,129,0.4)',
                            color: '#10b981',
                            padding: '0.4rem 0.75rem',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          Mark Paid & Settled
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── 6. PAYMENT HISTORY TAB ────────────────────────────────────── */}
      {activeTab === 'HISTORY' && (
        <div style={{ background: '#FFFFFF', borderRadius: '12px', border: '1px solid var(--border-color)', overflow: 'hidden' }}>
          <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-color)' }}>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Completed & Settled Payment Disbursements
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0' }}>
              Historical payment settlements recorded from completed payment batches.
            </p>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'rgba(255, 255, 255, 0.02)', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)', textTransform: 'uppercase', fontSize: '0.74rem' }}>
                  <th style={{ padding: '0.85rem 1rem' }}>Account No</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Customer Name</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Net Type</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Bank / Branch</th>
                  <th style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>Payment Settled</th>
                  <th style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>Stamp Duty</th>
                  <th style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>Amount Payable</th>
                  <th style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>Status</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Settled Date</th>
                </tr>
              </thead>
              <tbody>
                {historyItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '3.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                      <FileCheck2 size={36} style={{ margin: '0 auto 0.75rem', opacity: 0.35 }} />
                      <div style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-secondary)' }}>No Settled Payments Recorded Yet</div>
                    </td>
                  </tr>
                ) : (
                  historyItems.map(item => (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                      <td style={{ padding: '0.85rem 1rem', fontFamily: 'monospace', fontWeight: 700, color: '#38bdf8' }}>
                        {item.accountNo}
                      </td>
                      <td style={{ padding: '0.85rem 1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{item.customerName}</td>
                      <td style={{ padding: '0.85rem 1rem', color: 'var(--text-secondary)' }}>{item.solarType || '—'}</td>
                      <td style={{ padding: '0.85rem 1rem', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                        {item.bankCode || '—'} / {item.branchCode || '—'} ({item.bankAccountNo || '—'})
                      </td>
                      <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: 'var(--text-primary)' }}>
                        {formatLKR(item.totalPayable)}
                      </td>
                      <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#f87171' }}>
                        {formatLKR(item.stampDuty != null ? item.stampDuty : (Number(item.totalPayable) >= 25000 ? 25 : 0))}
                      </td>
                      <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#10b981' }}>
                        {formatLKR(item.amountPayable != null ? item.amountPayable : (Number(item.totalPayable) >= 25000 ? Math.max(0, Number(item.totalPayable) - 25) : Number(item.totalPayable)))}
                      </td>
                      <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                        <span style={{ padding: '0.2rem 0.55rem', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.2)', color: '#10b981', fontWeight: 800, fontSize: '0.74rem' }}>
                          PAID
                        </span>
                      </td>
                      <td style={{ padding: '0.85rem 1rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                        {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── 7. PROFESSIONAL PAYMENT DETAILS DRAWER / MODAL ─────────────── */}
      {detailsModalOpen && selectedCustomerDetails && (
        <div className="payment-dossier-overlay" style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '1.5rem'
        }}>
          <div className="payment-dossier-modal" style={{
            background: '#FFFFFF',
            border: '1px solid var(--border-color)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '960px',
            maxHeight: '92vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 16px 40px -12px rgba(15, 23, 42, 0.2)'
          }}>
            {/* Modal Header */}
            <div className="payment-dossier-header" style={{
              padding: '1.25rem 1.75rem',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: '#F8FAFC'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                    Customer Payment Dossier & Eligibility Verification
                  </h3>
                  <span style={{
                    padding: '0.2rem 0.65rem',
                    borderRadius: '999px',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    background: selectedCustomerDetails.paymentInfo?.paymentStatus === 'READY'
                      ? 'rgba(16,185,129,0.15)'
                      : selectedCustomerDetails.paymentInfo?.paymentStatus === 'PAID'
                        ? 'rgba(16,185,129,0.25)'
                        : 'rgba(245,158,11,0.15)',
                    color: selectedCustomerDetails.paymentInfo?.paymentStatus === 'READY' || selectedCustomerDetails.paymentInfo?.paymentStatus === 'PAID'
                      ? '#10b981'
                      : '#f59e0b',
                    border: `1px solid ${selectedCustomerDetails.paymentInfo?.paymentStatus === 'READY' ? 'rgba(16,185,129,0.3)' : 'rgba(245,158,11,0.3)'}`
                  }}>
                    {selectedCustomerDetails.paymentInfo?.paymentStatus || 'ON HOLD'}
                  </span>
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                  Account: <strong style={{ color: '#38bdf8', fontFamily: 'monospace' }}>{selectedCustomerDetails.customerInfo?.accountNumber || selectedCustomerDetails.record?.accountNo}</strong> • {selectedCustomerDetails.customerInfo?.customerName} • Billing Month: <strong style={{ color: '#D97706' }}>{selectedCustomerDetails.billingInfo?.billingMonth}</strong>
                </div>

                {/* Multi-Payment Switcher Tabs */}
                {selectedCustomerDetails.allCustomerPayments && selectedCustomerDetails.allCustomerPayments.length > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.65rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.76rem', color: '#94a3b8', fontWeight: 600 }}>
                      Multiple Payments ({selectedCustomerDetails.allCustomerPayments.length}):
                    </span>
                    {selectedCustomerDetails.allCustomerPayments.map((p, pIdx) => {
                      const currentKey = selectedCustomerDetails.recordKey || selectedCustomerDetails.record?.recordKey;
                      const isCurrent = (p.recordKey && p.recordKey === currentKey) || (!currentKey && pIdx === 0);
                      const isPReady = p.paymentStatus === 'READY' || p.paymentEligibility === 'READY';
                      return (
                        <button
                          key={p.recordKey || pIdx}
                          onClick={() => openCustomerDetails(
                            selectedCustomerDetails.customerInfo?.accountNumber || selectedCustomerDetails.record?.accountNo,
                            p.billingMonth,
                            drawerTab,
                            p.recordKey
                          )}
                          style={{
                            padding: '0.25rem 0.6rem',
                            borderRadius: '6px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: isCurrent ? '1px solid #38bdf8' : '1px solid var(--border-color)',
                            background: isCurrent ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                            color: isCurrent ? '#38bdf8' : 'var(--text-secondary)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <span>{p.paymentLabel || `Payment ${pIdx + 1}`}</span>
                          <span style={{ fontFamily: 'monospace', fontSize: '0.7rem', color: isPReady ? '#10b981' : '#f59e0b' }}>
                            {formatLKR(p.totalPayable != null ? p.totalPayable : p.currentPayment)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                onClick={() => setDetailsModalOpen(false)}
                className="modal-close-btn"
                title="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Internal Navigation Tabs */}
            <div className="payment-dossier-tabs" style={{
              display: 'flex',
              gap: '0.5rem',
              padding: '0.6rem 1.75rem',
              borderBottom: '1px solid var(--border-color)',
              background: '#FFFFFF'
            }}>
              <button
                onClick={() => setDrawerTab('overview')}
                style={{
                  background: drawerTab === 'overview' ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                  border: drawerTab === 'overview' ? '1px solid rgba(56, 189, 248, 0.35)' : '1px solid transparent',
                  color: drawerTab === 'overview' ? '#38bdf8' : 'var(--text-secondary)',
                  padding: '0.4rem 0.85rem',
                  borderRadius: '6px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Overview & Financials
              </button>

              <button
                onClick={() => setDrawerTab('mismatches')}
                style={{
                  background: drawerTab === 'mismatches' ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                  border: drawerTab === 'mismatches' ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid transparent',
                  color: drawerTab === 'mismatches' ? '#f87171' : 'var(--text-secondary)',
                  padding: '0.4rem 0.85rem',
                  borderRadius: '6px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Mismatch Comparisons ({selectedCustomerDetails.validationInfo?.mismatches?.length || 0})
              </button>

              <button
                onClick={() => setDrawerTab('checklist')}
                style={{
                  background: drawerTab === 'checklist' ? 'rgba(245, 158, 11, 0.15)' : 'transparent',
                  border: drawerTab === 'checklist' ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid transparent',
                  color: drawerTab === 'checklist' ? '#fbbf24' : 'var(--text-secondary)',
                  padding: '0.4rem 0.85rem',
                  borderRadius: '6px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Required Details Checklist ({selectedCustomerDetails.validationInfo?.missingDetails?.length || 0} missing)
              </button>

              <button
                onClick={() => setDrawerTab('resolve')}
                style={{
                  background: drawerTab === 'resolve' ? 'rgba(16, 185, 129, 0.15)' : 'transparent',
                  border: drawerTab === 'resolve' ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid transparent',
                  color: drawerTab === 'resolve' ? '#10b981' : 'var(--text-secondary)',
                  padding: '0.4rem 0.85rem',
                  borderRadius: '6px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  marginLeft: 'auto',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem'
                }}
              >
                <Wrench size={13} />
                <span>Resolve Issue & Re-evaluate</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="payment-dossier-body" style={{ padding: '1.5rem 1.75rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* TAB 1: OVERVIEW & FINANCIALS */}
              {drawerTab === 'overview' && (
                <>
                  {/* Payment Hold Banner if held */}
                  {selectedCustomerDetails.paymentInfo?.paymentStatus !== 'READY' && selectedCustomerDetails.paymentInfo?.paymentStatus !== 'PAID' && (
                    <div style={{ background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '10px', padding: '1rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#D97706', fontWeight: 700, fontSize: '0.92rem', marginBottom: '0.35rem' }}>
                        <AlertTriangle size={18} />
                        <span>Payment Hold — {selectedCustomerDetails.billingInfo?.billingMonth}</span>
                      </div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                        This customer's payment is withheld due to one or more blocking validation discrepancies:
                      </div>
                      <ul style={{ margin: 0, paddingLeft: '1.4rem', fontSize: '0.83rem', color: '#f87171', lineHeight: '1.5' }}>
                        {(selectedCustomerDetails.validationInfo?.blockingIssues || selectedCustomerDetails.blockingIssues || ['Blocking discrepancy active']).map((issue, idx) => (
                          <li key={idx}>{issue}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Multi-Payment Timeline & Breakdown Banner */}
                  {selectedCustomerDetails.allCustomerPayments && selectedCustomerDetails.allCustomerPayments.length > 1 && (
                    <div style={{
                      background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.12), rgba(17, 24, 39, 0.85))',
                      border: '1px solid rgba(99, 102, 241, 0.35)',
                      borderRadius: '10px',
                      padding: '1.15rem 1.25rem'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#a5b4fc', fontWeight: 700, fontSize: '0.92rem' }}>
                          <Layers size={18} style={{ color: '#818cf8' }} />
                          <span>Customer Multi-Payment Schedule ({selectedCustomerDetails.allCustomerPayments.length} Active Records)</span>
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          Combined Customer Total: <strong style={{ color: '#10b981', fontFamily: 'monospace', fontSize: '0.95rem' }}>
                            {formatLKR(selectedCustomerDetails.allCustomerPayments.reduce((acc, p) => acc + Number(p.totalPayable != null ? p.totalPayable : (p.currentPayment || 0)), 0))}
                          </strong>
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.65rem' }}>
                        {selectedCustomerDetails.allCustomerPayments.map((p, pIdx) => {
                          const currentKey = selectedCustomerDetails.recordKey || selectedCustomerDetails.record?.recordKey;
                          const isCurrent = (p.recordKey && p.recordKey === currentKey) || (!currentKey && pIdx === 0);
                          const isPReady = p.paymentStatus === 'READY' || p.paymentEligibility === 'READY';
                          return (
                            <div
                              key={p.recordKey || pIdx}
                              onClick={() => openCustomerDetails(
                                selectedCustomerDetails.customerInfo?.accountNumber || selectedCustomerDetails.record?.accountNo,
                                p.billingMonth,
                                drawerTab,
                                p.recordKey
                              )}
                              style={{
                                background: isCurrent ? 'rgba(99, 102, 241, 0.22)' : 'rgba(0,0,0,0.25)',
                                border: isCurrent ? '1.5px solid #818cf8' : '1px solid rgba(255,255,255,0.08)',
                                borderRadius: '8px',
                                padding: '0.75rem 0.9rem',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.35rem',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: isCurrent ? '#818cf8' : 'var(--text-primary)' }}>
                                  {p.paymentLabel || `Payment ${pIdx + 1}`}
                                </span>
                                <span style={{
                                  fontSize: '0.68rem',
                                  padding: '0.1rem 0.45rem',
                                  borderRadius: '4px',
                                  fontWeight: 800,
                                  background: isPReady ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.15)',
                                  color: isPReady ? '#10b981' : '#fbbf24'
                                }}>
                                  {p.paymentStatus || (isPReady ? 'READY' : 'ON HOLD')}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                                Period: <strong style={{ color: 'var(--text-primary)' }}>{p.billingMonth || p.billingPeriod || '—'}</strong>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.2rem', paddingTop: '0.3rem', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Payable:</span>
                                <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#10b981', fontSize: '0.85rem' }}>
                                  {formatLKR(p.totalPayable != null ? p.totalPayable : p.currentPayment)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3 Panels: Customer Info, Billing Info, Payment Info */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
                    {/* Panel 1: Customer Information */}
                    <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', padding: '1.15rem' }}>
                      <h4 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <User size={15} />
                        <span>Customer Information</span>
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Account Number:</span>
                          <strong style={{ fontFamily: 'monospace', color: 'var(--text-primary)' }}>{selectedCustomerDetails.customerInfo?.accountNumber}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Customer Name:</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{selectedCustomerDetails.customerInfo?.customerName}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Net Type:</span>
                          <span style={{ fontWeight: 600, color: '#3B7EF6' }}>{selectedCustomerDetails.customerInfo?.netType}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Bank Code:</span>
                          <span style={{ fontFamily: 'monospace' }}>{selectedCustomerDetails.customerInfo?.bankCode || '—'}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Branch Code:</span>
                          <span style={{ fontFamily: 'monospace' }}>{selectedCustomerDetails.customerInfo?.branchCode || '—'}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Bank Account No:</span>
                          <span style={{ fontFamily: 'monospace', color: '#10b981' }}>{selectedCustomerDetails.customerInfo?.bankAccountNo || '—'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Panel 2: Billing Information */}
                    <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', padding: '1.15rem' }}>
                      <h4 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#D97706', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <Zap size={15} />
                        <span>Billing Information</span>
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Billing Month:</span>
                          <strong style={{ color: 'var(--text-primary)' }}>{selectedCustomerDetails.billingInfo?.billingMonth}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Billing Period Dates:</span>
                          <span>{selectedCustomerDetails.billingInfo?.fromDate || '—'} to {selectedCustomerDetails.billingInfo?.toDate || '—'}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Import Units:</span>
                          <span style={{ fontFamily: 'monospace' }}>{selectedCustomerDetails.billingInfo?.importUnits || 0} kWh</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Export Units:</span>
                          <span style={{ fontFamily: 'monospace' }}>{selectedCustomerDetails.billingInfo?.exportUnits || 0} kWh</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Unit Rate:</span>
                          <strong style={{ fontFamily: 'monospace', color: '#38bdf8' }}>LKR {selectedCustomerDetails.billingInfo?.unitRate || '—'}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Current Payment:</span>
                          <strong style={{ fontFamily: 'monospace', color: '#10b981' }}>{formatLKR(selectedCustomerDetails.billingInfo?.currentPayment)}</strong>
                        </div>
                      </div>
                    </div>

                    {/* Panel 3: Payment Information */}
                    <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', padding: '1.15rem' }}>
                      <h4 style={{ fontSize: '0.88rem', fontWeight: 700, color: '#10b981', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <DollarSign size={15} />
                        <span>Payment & Eligibility</span>
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.83rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Payment Status:</span>
                          <strong style={{ color: selectedCustomerDetails.paymentInfo?.paymentStatus === 'READY' ? '#10b981' : '#f59e0b' }}>
                            {selectedCustomerDetails.paymentInfo?.paymentStatus}
                          </strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Eligibility:</span>
                          <span style={{ fontWeight: 700, color: selectedCustomerDetails.paymentInfo?.isEligible ? '#10b981' : '#f87171' }}>
                            {selectedCustomerDetails.paymentInfo?.paymentEligibility}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Bill Set-Off:</span>
                          <span style={{ fontFamily: 'monospace', color: '#D97706' }}>{formatLKR(selectedCustomerDetails.paymentInfo?.billSetOff)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Outstanding Balance:</span>
                          <span style={{ fontFamily: 'monospace', color: Number(selectedCustomerDetails.paymentInfo?.outstandingBalance) > 0 ? '#f87171' : 'var(--text-muted)' }}>
                            {formatLKR(selectedCustomerDetails.paymentInfo?.outstandingBalance)}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-color)', paddingTop: '0.4rem', marginTop: '0.2rem' }}>
                          <strong style={{ color: 'var(--text-primary)' }}>Total Payable:</strong>
                          <strong style={{ fontFamily: 'monospace', color: '#10b981', fontSize: '1rem' }}>{formatLKR(selectedCustomerDetails.paymentInfo?.totalPayable)}</strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 4: VALIDATION DETAILS */}
                  <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', padding: '1.25rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.65rem' }}>
                      <div>
                        <h4 style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          Validation Details
                        </h4>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                          Evaluated against active rules for <strong>{selectedCustomerDetails.billingInfo?.billingMonth}</strong>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Status:</span>
                        <span style={{
                          padding: '0.2rem 0.65rem',
                          borderRadius: '4px',
                          fontSize: '0.76rem',
                          fontWeight: 800,
                          background: selectedCustomerDetails.validationInfo?.validationStatus === 'ERROR'
                            ? 'rgba(239, 68, 68, 0.15)'
                            : selectedCustomerDetails.validationInfo?.validationStatus === 'WARNING'
                              ? 'rgba(245, 158, 11, 0.15)'
                              : 'rgba(16, 185, 129, 0.15)',
                          color: selectedCustomerDetails.validationInfo?.validationStatus === 'ERROR'
                            ? '#ef4444'
                            : selectedCustomerDetails.validationInfo?.validationStatus === 'WARNING'
                              ? '#fbbf24'
                              : '#10b981'
                        }}>
                          {selectedCustomerDetails.validationInfo?.validationStatus || 'VALID'}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
                      {/* Sub-Panel A: Mismatches */}
                      <div style={{ background: 'rgba(0,0,0,0.2)', padding: '0.85rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#3B7EF6' }}>Mismatches</span>
                          <button
                            onClick={() => setDrawerTab('mismatches')}
                            style={{ background: 'transparent', border: 'none', color: '#38bdf8', fontSize: '0.75rem', cursor: 'pointer', textDecoration: 'underline' }}
                          >
                            Compare Side-by-Side
                          </button>
                        </div>
                        {selectedCustomerDetails.validationInfo?.mismatches?.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {selectedCustomerDetails.validationInfo.mismatches.map((m, idx) => (
                              <div key={idx} style={{ fontSize: '0.78rem', color: '#f87171', background: 'rgba(239,68,68,0.1)', padding: '0.35rem 0.5rem', borderRadius: '4px' }}>
                                <strong>{m.field}</strong>: Master "<em>{String(m.masterValue)}</em>" ≠ Source "<em>{String(m.sourceValue)}</em>"
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.8rem', color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Check size={14} /> No data mismatches detected
                          </div>
                        )}
                      </div>

                      {/* Sub-Panel B: Missing Details */}
                      <div style={{ background: 'rgba(0,0,0,0.2)', padding: '0.85rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#D97706' }}>Missing Details</span>
                          <button
                            onClick={() => setDrawerTab('checklist')}
                            style={{ background: 'transparent', border: 'none', color: '#D97706', fontSize: '0.75rem', cursor: 'pointer', textDecoration: 'underline' }}
                          >
                            View Checklist
                          </button>
                        </div>
                        {selectedCustomerDetails.validationInfo?.missingDetails?.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                            {selectedCustomerDetails.validationInfo.missingDetails.map((f, idx) => (
                              <div key={idx} style={{ fontSize: '0.78rem', color: '#f87171', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                <span>❌</span> <span>{f}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.8rem', color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Check size={14} /> All required details complete
                          </div>
                        )}
                      </div>

                      {/* Sub-Panel C: Validation Errors */}
                      <div style={{ background: 'rgba(0,0,0,0.2)', padding: '0.85rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#c084fc', marginBottom: '0.45rem' }}>Validation Errors</div>
                        {selectedCustomerDetails.validationInfo?.validationErrors && selectedCustomerDetails.validationInfo.validationErrors.length > 0 ? (
                          <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.78rem', color: '#f87171', lineHeight: '1.4' }}>
                            {selectedCustomerDetails.validationInfo.validationErrors.map((err, idx) => (
                              <li key={idx}>{String(err)}</li>
                            ))}
                          </ul>
                        ) : (
                          <div style={{ fontSize: '0.8rem', color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Check size={14} /> Zero validation errors
                          </div>
                        )}
                      </div>

                      {/* Sub-Panel D: Hold Reasons */}
                      <div style={{ background: 'rgba(0,0,0,0.2)', padding: '0.85rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#f87171', marginBottom: '0.45rem' }}>Hold Reasons</div>
                        {selectedCustomerDetails.validationInfo?.holdReasons && selectedCustomerDetails.validationInfo.holdReasons.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                            {selectedCustomerDetails.validationInfo.holdReasons.map((hr, idx) => (
                              <div key={idx} style={{ fontSize: '0.78rem', color: '#f87171', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                <AlertCircle size={13} /> <span>{hr}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.8rem', color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <Check size={14} /> No active payment holds
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* TAB 2: MISMATCH COMPARISONS */}
              {drawerTab === 'mismatches' && (
                <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', overflow: 'hidden' }}>
                  <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--border-color)' }}>
                    <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                      Field Comparison: Master Value vs Source Value
                    </h4>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0' }}>
                      Month-specific comparison of master directory records versus monthly billing uploads for <strong>{selectedCustomerDetails.billingInfo?.billingMonth}</strong>.
                    </p>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                    <thead>
                      <tr style={{ background: 'rgba(255,255,255,0.02)', borderBottom: '1px solid var(--border-color)', color: 'var(--text-secondary)' }}>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Field</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'left', color: '#3B7EF6' }}>Master Value</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'left', color: '#D97706' }}>Source Value</th>
                        <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedCustomerDetails.comparisons || []).map((comp, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid var(--border-color)', background: comp.isMismatch ? 'rgba(239, 68, 68, 0.07)' : 'transparent' }}>
                          <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            {comp.field}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontFamily: 'monospace', color: 'var(--text-primary)' }}>
                            {String(comp.masterValue)}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', fontFamily: 'monospace', color: comp.isMismatch ? '#f87171' : 'var(--text-primary)', fontWeight: comp.isMismatch ? 700 : 400 }}>
                            {String(comp.sourceValue)}
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>
                            {comp.isMismatch ? (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '4px', background: 'rgba(239,68,68,0.18)', color: '#f87171', fontWeight: 800, fontSize: '0.75rem' }}>
                                MISMATCH
                              </span>
                            ) : (
                              <span style={{ padding: '0.2rem 0.55rem', borderRadius: '4px', background: 'rgba(16,185,129,0.15)', color: '#059669', fontWeight: 700, fontSize: '0.75rem' }}>
                                MATCHED
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 3: REQUIRED DETAILS CHECKLIST */}
              {drawerTab === 'checklist' && (
                <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', padding: '1.25rem' }}>
                  <div style={{ marginBottom: '1.25rem' }}>
                    <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                      Required Details Verification Checklist
                    </h4>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.2rem 0 0' }}>
                      All required fields must be present and valid before payment disbursement can be approved for <strong>{selectedCustomerDetails.billingInfo?.billingMonth}</strong>.
                    </p>
                  </div>

                  {/* Summary of missing details if any */}
                  {selectedCustomerDetails.validationInfo?.missingDetails?.length > 0 && (
                    <div style={{ background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '8px', padding: '0.85rem 1rem', marginBottom: '1.25rem' }}>
                      <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#f87171', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Missing Details:
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                        {selectedCustomerDetails.validationInfo.missingDetails.map((f, idx) => (
                          <div key={idx} style={{ fontSize: '0.82rem', color: '#f87171', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
                            <span>❌</span> <span>{f}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' }}>
                    {(selectedCustomerDetails.requiredFieldChecklist || []).map((item, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '0.7rem 0.85rem',
                          borderRadius: '8px',
                          background: item.isPresent ? 'rgba(16, 185, 129, 0.05)' : 'rgba(239, 68, 68, 0.08)',
                          border: `1px solid ${item.isPresent ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.3)'}`
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                          <span style={{ fontSize: '1rem' }}>{item.isPresent ? '✓' : '❌'}</span>
                          <span style={{ fontSize: '0.83rem', fontWeight: 600, color: item.isPresent ? 'var(--text-primary)' : '#f87171' }}>
                            {item.fieldName}
                          </span>
                        </div>
                        <span style={{ fontSize: '0.76rem', color: item.isPresent ? 'var(--text-secondary)' : '#f87171', fontFamily: 'monospace' }}>
                          {item.isPresent ? item.value : 'MISSING'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: RESOLVE ISSUE & RE-EVALUATE */}
              {drawerTab === 'resolve' && (
                <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', padding: '1.25rem' }}>
                  <div style={{ marginBottom: '1.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#10b981', fontWeight: 700, fontSize: '1rem', marginBottom: '0.25rem' }}>
                      <Wrench size={18} />
                      <span>In-Place Staging Correction & Auto Re-validation</span>
                    </div>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                      Correct customer information for <strong>{selectedCustomerDetails.billingInfo?.billingMonth}</strong>. Saving will re-run validations, re-compute financials, and automatically promote status from <strong>ON HOLD → READY</strong> if resolved.
                    </p>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.35rem', fontWeight: 700 }}>Customer Name</label>
                      <input
                        type="text"
                        value={correctionForm.customerName || ''}
                        onChange={(e) => setCorrectionForm({ ...correctionForm, customerName: e.target.value })}
                        style={{ width: '100%', background: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.5rem 0.75rem', borderRadius: '6px', fontSize: '0.85rem' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.35rem', fontWeight: 700 }}>Bank Account No</label>
                      <input
                        type="text"
                        value={correctionForm.bankAccountNo || ''}
                        onChange={(e) => setCorrectionForm({ ...correctionForm, bankAccountNo: e.target.value })}
                        style={{ width: '100%', background: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.5rem 0.75rem', borderRadius: '6px', fontSize: '0.85rem' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.35rem', fontWeight: 700 }}>Bank Code</label>
                      <input
                        type="text"
                        value={correctionForm.bankCode || ''}
                        onChange={(e) => setCorrectionForm({ ...correctionForm, bankCode: e.target.value })}
                        style={{ width: '100%', background: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.5rem 0.75rem', borderRadius: '6px', fontSize: '0.85rem' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.35rem', fontWeight: 700 }}>Branch Code</label>
                      <input
                        type="text"
                        value={correctionForm.branchCode || ''}
                        onChange={(e) => setCorrectionForm({ ...correctionForm, branchCode: e.target.value })}
                        style={{ width: '100%', background: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.5rem 0.75rem', borderRadius: '6px', fontSize: '0.85rem' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.35rem', fontWeight: 700 }}>Net Type</label>
                      <select
                        value={correctionForm.solarType || ''}
                        onChange={(e) => setCorrectionForm({ ...correctionForm, solarType: e.target.value })}
                        style={{ width: '100%', background: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.5rem 0.75rem', borderRadius: '6px', fontSize: '0.85rem' }}
                      >
                        <option value="Net Plus">Net Plus</option>
                        <option value="Net Plus Plus">Net Plus Plus</option>
                        <option value="Net Metering">Net Metering</option>
                        <option value="Net Accounting">Net Accounting</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.35rem', fontWeight: 700 }}>Unit Rate (LKR)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={correctionForm.unitRate || ''}
                        onChange={(e) => setCorrectionForm({ ...correctionForm, unitRate: e.target.value })}
                        style={{ width: '100%', background: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.5rem 0.75rem', borderRadius: '6px', fontSize: '0.85rem' }}
                      />
                    </div>
                  </div>

                  <button
                    onClick={handleSaveCorrection}
                    disabled={actionLoading}
                    style={{
                      background: 'linear-gradient(135deg, #10b981, #059669)',
                      border: 'none',
                      color: '#fff',
                      padding: '0.65rem 1.4rem',
                      borderRadius: '8px',
                      fontSize: '0.88rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      boxShadow: '0 4px 12px rgba(16, 185, 129, 0.3)'
                    }}
                  >
                    <CheckCircle2 size={16} />
                    <span>Save Correction & Re-evaluate Payment Eligibility</span>
                  </button>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="payment-dossier-footer" style={{
              padding: '1rem 1.75rem',
              borderTop: '1px solid var(--border-color)',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.75rem',
              background: 'rgba(0,0,0,0.15)'
            }}>
              <button
                onClick={() => {
                  const acc = selectedCustomerDetails.record?.accountNo || selectedCustomerDetails.customerInfo?.accountNumber;
                  setDetailsModalOpen(false);
                  if (acc) navigate(`/customers?accountNo=${acc}&tab=payment`);
                }}
                style={{
                  background: 'rgba(56, 189, 248, 0.15)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  color: '#38bdf8',
                  padding: '0.55rem 1.1rem',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem'
                }}
              >
                <User size={15} />
                <span>Open in Customer 360</span>
              </button>

              <button
                onClick={() => setDetailsModalOpen(false)}
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                  padding: '0.55rem 1.1rem',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '0.85rem',
                  fontWeight: 600
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 8. PAYMENT BATCH REVIEW & CONFIRMATION MODAL ──────────────── */}
      {batchReviewModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0, 0, 0, 0.8)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '1.5rem'
        }}>
          <div style={{
            background: '#FFFFFF',
            border: '1px solid var(--border-color)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '650px',
            overflow: 'hidden',
            boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.7)'
          }}>
            {/* Header */}
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(0,0,0,0.15)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <ShieldCheck size={22} style={{ color: '#10b981' }} />
                <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                  Confirm Payment Batch Creation
                </h3>
              </div>
              <button
                onClick={() => setBatchReviewModalOpen(false)}
                className="modal-close-btn"
                title="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Content */}
            <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)', borderRadius: '10px', padding: '1rem' }}>
                <div style={{ fontSize: '0.88rem', color: 'var(--text-primary)', lineHeight: '1.5' }}>
                  You are bundling <strong style={{ color: '#059669' }}>{selectedFinancials.eligibleCount}</strong> PAYMENT READY customer(s) into an official payment batch for supervisor approval and bank disbursement.
                </div>
              </div>

              {/* Warning if any ON HOLD customers were attempted */}
              {selectedFinancials.onHoldCount > 0 && (
                <div style={{ background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '10px', padding: '0.85rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: '#D97706', fontWeight: 700, fontSize: '0.85rem' }}>
                    <AlertTriangle size={16} />
                    <span>{selectedFinancials.onHoldCount} Selected Account(s) Are ON HOLD & Excluded:</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.35rem', fontFamily: 'monospace' }}>
                    {selectedFinancials.onHoldAccounts.join(', ')}
                  </div>
                </div>
              )}

              {/* Financial Totals Breakdown */}
              <div style={{ background: '#FFFFFF', borderRadius: '10px', border: '1px solid var(--border-color)', padding: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem', fontSize: '0.88rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Selected Eligible Customers:</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{selectedFinancials.eligibleCount}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem', fontSize: '0.88rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Total Current Payment:</span>
                  <span style={{ fontFamily: 'monospace', color: 'var(--text-primary)' }}>{formatLKR(selectedFinancials.currentPayment)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem', fontSize: '0.88rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Total Bill Outstanding Set Off:</span>
                  <span style={{ fontFamily: 'monospace', color: '#D97706' }}>{formatLKR(selectedFinancials.billSetOff)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem', fontSize: '0.88rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Total Outstanding Carried Balance:</span>
                  <span style={{ fontFamily: 'monospace', color: '#f87171' }}>{formatLKR(selectedFinancials.outstandingBalance)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', marginTop: '0.5rem', fontSize: '1.05rem' }}>
                  <strong style={{ color: '#10b981' }}>Total Net Payable Amount:</strong>
                  <strong style={{ fontFamily: 'monospace', color: '#10b981', fontSize: '1.2rem' }}>{formatLKR(selectedFinancials.totalPayable)}</strong>
                </div>
              </div>

              {/* Security check badge */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                <Lock size={14} style={{ color: '#10b981' }} />
                <span>Backend enforcement active: Ineligible accounts are strictly rejected from entering payment batches.</span>
              </div>
            </div>

            {/* Footer */}
            <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', background: 'rgba(0,0,0,0.15)' }}>
              <button
                onClick={() => setBatchReviewModalOpen(false)}
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.55rem 1.1rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                Cancel
              </button>
              <button
                onClick={handleCreateBatch}
                disabled={actionLoading || selectedFinancials.eligibleCount === 0}
                style={{
                  background: 'linear-gradient(135deg, #10b981, #059669)',
                  border: 'none',
                  color: '#fff',
                  padding: '0.55rem 1.4rem',
                  borderRadius: '6px',
                  fontWeight: 700,
                  cursor: selectedFinancials.eligibleCount > 0 ? 'pointer' : 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  boxShadow: '0 4px 12px rgba(16, 185, 129, 0.35)'
                }}
              >
                <CheckCircle2 size={16} />
                <span>Confirm & Create Batch</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 9. BATCH ITEMS VIEW MODAL ─────────────────────────────────── */}
      {batchDetailsModalOpen && selectedBatchDetails && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0, 0, 0, 0.8)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '1.5rem'
        }}>
          <div style={{
            background: '#FFFFFF',
            border: '1px solid var(--border-color)',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '880px',
            maxHeight: '88vh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.7)'
          }}>
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(0,0,0,0.15)' }}>
              <div>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0, fontFamily: 'monospace' }}>
                  {selectedBatchDetails.batch?.batchNumber}
                </h3>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                  Period: <strong>{selectedBatchDetails.batch?.billingPeriod}</strong> • Total: <strong style={{ color: '#10b981' }}>{formatLKR(selectedBatchDetails.batch?.totalPayableAmount)}</strong> • Status: <strong>{selectedBatchDetails.batch?.status}</strong>
                </div>
              </div>
              <button
                onClick={() => setBatchDetailsModalOpen(false)}
                className="modal-close-btn"
                title="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '1rem', overflowY: 'auto', flex: 1 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-color)', textAlign: 'left', textTransform: 'uppercase', fontSize: '0.74rem' }}>
                    <th style={{ padding: '0.65rem 0.85rem' }}>Account No</th>
                    <th style={{ padding: '0.65rem 0.85rem' }}>Customer Name</th>
                    <th style={{ padding: '0.65rem 0.85rem' }}>Bank / Branch</th>
                    <th style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>Payment Settled</th>
                    <th style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>Stamp Duty</th>
                    <th style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>Amount Payable</th>
                    <th style={{ padding: '0.65rem 0.85rem', textAlign: 'center' }}>Item Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedBatchDetails.items || []).map(item => (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                      <td style={{ padding: '0.65rem 0.85rem', fontFamily: 'monospace', fontWeight: 700, color: '#38bdf8' }}>{item.accountNo}</td>
                      <td style={{ padding: '0.65rem 0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>{item.customerName}</td>
                      <td style={{ padding: '0.65rem 0.85rem', color: 'var(--text-secondary)' }}>{item.bankCode || '—'} / {item.branchCode || '—'}</td>
                      <td style={{ padding: '0.65rem 0.85rem', textAlign: 'right', fontFamily: 'monospace', color: 'var(--text-primary)', fontWeight: 700 }}>
                        {formatLKR(item.totalPayable)}
                      </td>
                      <td style={{ padding: '0.65rem 0.85rem', textAlign: 'right', fontFamily: 'monospace', color: '#f87171', fontWeight: 700 }}>
                        {formatLKR(item.stampDuty != null ? item.stampDuty : (Number(item.totalPayable) >= 25000 ? 25 : 0))}
                      </td>
                      <td style={{ padding: '0.65rem 0.85rem', textAlign: 'right', fontFamily: 'monospace', color: '#10b981', fontWeight: 700 }}>
                        {formatLKR(item.amountPayable != null ? item.amountPayable : (Number(item.totalPayable) >= 25000 ? Math.max(0, Number(item.totalPayable) - 25) : Number(item.totalPayable)))}
                      </td>
                      <td style={{ padding: '0.65rem 0.85rem', textAlign: 'center' }}>
                        <span style={{ padding: '0.15rem 0.5rem', borderRadius: '4px', background: 'rgba(255,255,255,0.06)', fontSize: '0.74rem', fontWeight: 600 }}>
                          {item.paymentStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', background: 'rgba(0,0,0,0.15)' }}>
              <button
                onClick={() => setBatchDetailsModalOpen(false)}
                style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', padding: '0.5rem 1.1rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 10. SUMMARY CARD DETAILS MODAL POPUP ─────────────────────── */}
      {summaryModalCard && (() => {
        const getModalCardConfig = (cardKey) => {
          switch (cardKey) {
            case 'TOTAL_CUSTOMERS':
              return {
                title: 'Total Customers Overview',
                icon: <User size={22} style={{ color: '#2563EB' }} />,
                color: '#2563EB',
                gradient: 'linear-gradient(135deg, #EFF6FF, #FFFFFF)',
                badgeColor: '#EFF6FF',
                badgeText: '#1D4ED8',
                badgeBorder: '#BFDBFE',
                stat: (summary.totalCustomers || summary.customerCount || 0).toLocaleString(),
                statLabel: 'Total Canonical Solar Producers',
                description: 'Complete directory of registered solar producers across the selected billing period and division scope. This count represents the complete backend dataset invariant of local filters.',
                filterTab: 'ALL',
                filterTabLabel: 'View All in Table',
                metrics: [
                  { label: 'Payment Ready', value: (summary.paymentReadyCount || 0).toLocaleString(), color: '#047857' },
                  { label: 'Payment On Hold', value: (summary.onHoldCount || 0).toLocaleString(), color: '#B45309' },
                  { label: 'Requires Review', value: (summary.reviewCount || 0).toLocaleString(), color: '#7E22CE' },
                  { label: 'Total Ready Payable', value: formatLKR(summary.totalPayable), color: '#0369A1' },
                  { label: 'Total Withheld Balance', value: formatLKR(summary.totalOnHold), color: '#B91C1C' }
                ],
                filterPredicate: () => true
              };

            case 'PAYMENT_READY':
              return {
                title: 'Payment Ready Verification',
                icon: <CheckCircle2 size={22} style={{ color: '#047857' }} />,
                color: '#047857',
                gradient: 'linear-gradient(135deg, #ECFDF5, #FFFFFF)',
                badgeColor: '#ECFDF5',
                badgeText: '#047857',
                badgeBorder: '#A7F3D0',
                stat: (summary.paymentReadyCount || 0).toLocaleString(),
                statLabel: 'Verified Eligible for Disbursement',
                description: 'Producers who have passed all 11 backend verification and banking integrity checks. These records are verified, free of payment holds, and ready for payment batch bundling.',
                filterTab: 'READY',
                filterTabLabel: 'View Payment Ready Tab',
                metrics: [
                  { label: 'Ready Producers', value: (summary.paymentReadyCount || 0).toLocaleString(), color: '#047857' },
                  { label: 'Ready Total Payable', value: formatLKR(summary.totalPayable), color: '#047857' },
                  { label: 'Verification Gates', value: '11 of 11 Passed', color: '#1D4ED8' },
                  { label: 'Batch Eligibility', value: 'Eligible for Batch Creation', color: '#047857' }
                ],
                filterPredicate: (c) => c.paymentStatus === 'READY' || c.isEligible
              };

            case 'PAYMENT_ON_HOLD':
              return {
                title: 'Payment On Hold Diagnostics',
                icon: <AlertTriangle size={22} style={{ color: '#B45309' }} />,
                color: '#B45309',
                gradient: 'linear-gradient(135deg, #FFFBEB, #FFFFFF)',
                badgeColor: '#FFFBEB',
                badgeText: '#92400E',
                badgeBorder: '#FDE68A',
                stat: (summary.onHoldCount || 0).toLocaleString(),
                statLabel: 'Withheld by Blocking Validations',
                description: 'Producers temporarily prevented from receiving disbursement due to active payment holds, missing bank or identity information, negative net calculations, or validation errors.',
                filterTab: 'ON_HOLD',
                filterTabLabel: 'View On Hold Tab',
                metrics: [
                  { label: 'On Hold Producers', value: (summary.onHoldCount || 0).toLocaleString(), color: '#B45309' },
                  { label: 'Total Withheld Balance', value: formatLKR(summary.totalOnHold), color: '#B91C1C' },
                  { label: 'Primary Blockers', value: 'Holds & Missing Details', color: '#D97706' },
                  { label: 'Resolution Path', value: 'Customer 360 / Edit Details', color: '#0369A1' }
                ],
                filterPredicate: (c) => c.paymentStatus === 'ON_HOLD' || (c.holdReasons && c.holdReasons.length > 0)
              };

            case 'REQUIRES_REVIEW':
              return {
                title: 'Requires Review Audit Queue',
                icon: <Clock size={22} style={{ color: '#7E22CE' }} />,
                color: '#7E22CE',
                gradient: 'linear-gradient(135deg, #FAF5FF, #FFFFFF)',
                badgeColor: '#FAF5FF',
                badgeText: '#7E22CE',
                badgeBorder: '#E9D5FF',
                stat: (summary.reviewCount || 0).toLocaleString(),
                statLabel: 'Pending Officer Investigation',
                description: 'Producers flagged with multi-source billing discrepancies, duplicate records, or pending supervisory batch review requiring official confirmation.',
                filterTab: 'REVIEW',
                filterTabLabel: 'View Requires Review Tab',
                metrics: [
                  { label: 'Flagged Records', value: (summary.reviewCount || 0).toLocaleString(), color: '#7E22CE' },
                  { label: 'Review Categories', value: 'Duplicate Sources / Batches', color: '#7E22CE' },
                  { label: 'Under Review Batches', value: batches.filter(b => b.status === 'UNDER_REVIEW' || b.status === 'SUBMITTED').length, color: '#B45309' },
                  { label: 'Audit Gateway', value: 'Supervisor Action Required', color: '#1D4ED8' }
                ],
                filterPredicate: (c) => c.paymentStatus === 'REVIEW'
              };

            case 'TOTAL_PAYABLE':
              return {
                title: 'Total Ready Payable Balance',
                icon: <DollarSign size={22} style={{ color: '#0369A1' }} />,
                color: '#0369A1',
                gradient: 'linear-gradient(135deg, #ECFEFF, #FFFFFF)',
                badgeColor: '#ECFEFF',
                badgeText: '#0E7490',
                badgeBorder: '#A5F3FC',
                stat: formatLKR(summary.totalPayable),
                statLabel: 'Net Approved Settlement Capital',
                description: 'Aggregated net settlement amount payable to verified ready producers. Calculated as: kWh Energy Purchase / Sales Amount minus Bill Set-Off and Retention Money.',
                filterTab: 'READY',
                filterTabLabel: 'View Ready Accounts in Table',
                metrics: [
                  { label: 'Ready Payable', value: formatLKR(summary.totalPayable), color: '#0369A1' },
                  { label: 'Eligible Payees', value: (summary.paymentReadyCount || 0).toLocaleString(), color: '#047857' },
                  { label: 'Formula Enforced', value: 'kWh Sales − SetOff − Retention', color: '#B45309' },
                  { label: 'Disbursement Status', value: 'Available for Batching', color: '#047857' }
                ],
                filterPredicate: (c) => (c.totalPayable != null && c.totalPayable > 0) || c.paymentStatus === 'READY'
              };

            case 'TOTAL_ON_HOLD':
              return {
                title: 'Total Withheld / On Hold Balance',
                icon: <Lock size={22} style={{ color: '#B91C1C' }} />,
                color: '#B91C1C',
                gradient: 'linear-gradient(135deg, #FEF2F2, #FFFFFF)',
                badgeColor: '#FEF2F2',
                badgeText: '#B91C1C',
                badgeBorder: '#FECACA',
                stat: formatLKR(summary.totalOnHold),
                statLabel: 'Withheld Financial Liability',
                description: 'Aggregate value of payments currently held or pending review due to active hold triggers, identity mismatches, or missing details awaiting verification.',
                filterTab: 'ON_HOLD',
                filterTabLabel: 'View On Hold Accounts in Table',
                metrics: [
                  { label: 'Withheld Total', value: formatLKR(summary.totalOnHold), color: '#B91C1C' },
                  { label: 'Withheld Producers', value: ((summary.onHoldCount || 0) + (summary.reviewCount || 0)).toLocaleString(), color: '#B45309' },
                  { label: 'Disbursement Guard', value: 'Strictly Locked', color: '#ef4444' },
                  { label: 'Release Trigger', value: 'Pass Validation Criteria', color: '#0369A1' }
                ],
                filterPredicate: (c) => c.paymentStatus === 'ON_HOLD' || c.paymentStatus === 'REVIEW' || (c.holdReasons && c.holdReasons.length > 0)
              };

            case 'MULTI_PAYMENTS':
              return {
                title: 'Multi-Payment Customer Records',
                icon: <Layers size={22} style={{ color: '#4338CA' }} />,
                color: '#4338CA',
                gradient: 'linear-gradient(135deg, #EEF2FF, #FFFFFF)',
                badgeColor: '#EEF2FF',
                badgeText: '#4338CA',
                badgeBorder: '#C7D2FE',
                stat: (summary.multiPaymentCustomersCount || 0).toLocaleString(),
                statLabel: 'Customers with Multiple Payments',
                description: 'Producers with multiple active payment records in this period (e.g. previously held payments released alongside the current billing cycle). Color-coded grouping and sequence tags ensure full payment traceability.',
                filterTab: 'ALL',
                filterTabLabel: 'Filter Multi-Payments in Table',
                onFilterClick: () => {
                  setMultiPaymentFilter(true);
                  setActiveTab('ALL');
                  setCurrentPage(0);
                  setSummaryModalCard(null);
                },
                metrics: [
                  { label: 'Multi-Pay Customers', value: (summary.multiPaymentCustomersCount || 0).toLocaleString(), color: '#4338CA' },
                  { label: 'Total Payment Records', value: (summary.multiPaymentCount || 0).toLocaleString(), color: '#4338CA' },
                  { label: 'Hold / Arrears Releases', value: 'Supported & Visualized', color: '#0369A1' },
                  { label: 'Grouping Method', value: 'Deterministic Color-Coded', color: '#047857' }
                ],
                filterPredicate: (c) => Boolean(c.hasMultiplePayments)
              };

            default:
              return null;
          }
        };

        const modalConfig = getModalCardConfig(summaryModalCard);
        if (!modalConfig) return null;

        const isTotalCustomersModal = summaryModalCard === 'TOTAL_CUSTOMERS';
        const isPaymentReadyModal = summaryModalCard === 'PAYMENT_READY';
        const isPaymentOnHoldModal = summaryModalCard === 'PAYMENT_ON_HOLD';
        const isTotalPayableModal = summaryModalCard === 'TOTAL_PAYABLE';
        const isTotalOnHoldModal = summaryModalCard === 'TOTAL_ON_HOLD';
        const isMultiPaymentsModal = summaryModalCard === 'MULTI_PAYMENTS';
        const isDivisionSummaryModal = isTotalCustomersModal || isPaymentReadyModal || isPaymentOnHoldModal || isTotalPayableModal || isTotalOnHoldModal || isMultiPaymentsModal;

        const totalCustomersCount = Number(summary.totalCustomers || summary.customerCount || 0);
        const paymentReadyCount = Number(summary.paymentReadyCount || 0);
        const onHoldCount = Number(summary.onHoldCount || 0);
        const totalPayableAmount = Number(summary.totalPayable || 0);
        const totalOnHoldAmount = Number(summary.totalOnHold || summary.totalOnHoldAmount || summary.onHoldAmount || 0);
        const multiPaymentCustomersCount = Number(summary.multiPaymentCustomersCount || 0);
        const multiPaymentRecordsCount = Number(summary.multiPaymentCount || 0);

        // ── Canonical division ordering ──────────────────────────────────
        const divisionOrder = ['Ampara', 'Batticaloa', 'Trincomalee', 'Valaichenai', 'Kalmunai'];
        const sortDivisions = (arr) => [...arr].sort((a, b) => {
          const idxA = divisionOrder.indexOf(a.division);
          const idxB = divisionOrder.indexOf(b.division);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          return a.division.localeCompare(b.division);
        });

        const DEFAULT_DIV_ROWS = divisionOrder.map(d => ({ division: d, customerCount: 0, percentage: 0 }));

        // Total Customers breakdown
        const rawTotalBreakdown = Array.isArray(summary.divisionBreakdown) && summary.divisionBreakdown.length > 0
          ? summary.divisionBreakdown : DEFAULT_DIV_ROWS;
        const divisionBreakdown = sortDivisions(rawTotalBreakdown);
        const reconciledSum = divisionBreakdown.reduce((s, d) => s + (d.customerCount || 0), 0);
        const maxDivisionCount = Math.max(...divisionBreakdown.map(d => d.customerCount || 0), 1);

        // Payment Ready breakdown
        const DEFAULT_READY_ROWS = divisionOrder.map(d => ({ division: d, readyCount: 0, percentage: 0, totalPayable: 0 }));
        const rawReadyBreakdown = Array.isArray(summary.readyDivisionBreakdown) && summary.readyDivisionBreakdown.length > 0
          ? summary.readyDivisionBreakdown : DEFAULT_READY_ROWS;
        const readyBreakdown = sortDivisions(rawReadyBreakdown);
        const reconciledReadyCount = readyBreakdown.reduce((s, d) => s + (d.readyCount || 0), 0);
        const reconciledReadyPayable = readyBreakdown.reduce((s, d) => s + (d.totalPayable || 0), 0);
        const maxReadyCount = Math.max(...readyBreakdown.map(d => d.readyCount || 0), 1);
        const maxPayableAmount = Math.max(...readyBreakdown.map(d => d.totalPayable || 0), 1);
        const isPayableCountsMatch = paymentReadyCount === reconciledReadyCount;
        const isPayableAmountsMatch = Math.abs(totalPayableAmount - reconciledReadyPayable) < 1.0;
        const isPayableReconciled = isPayableCountsMatch && (paymentReadyCount === 0 || isPayableAmountsMatch);

        // Payment On Hold breakdown
        const DEFAULT_ON_HOLD_ROWS = divisionOrder.map(d => ({ division: d, onHoldCount: 0, percentage: 0, totalPayable: 0, withheldAmount: 0 }));
        const rawOnHoldBreakdown = Array.isArray(summary.onHoldDivisionBreakdown) && summary.onHoldDivisionBreakdown.length > 0
          ? summary.onHoldDivisionBreakdown : DEFAULT_ON_HOLD_ROWS;
        const onHoldBreakdown = sortDivisions(rawOnHoldBreakdown);
        const reconciledOnHoldCount = onHoldBreakdown.reduce((s, d) => s + (d.onHoldCount || d.customerCount || 0), 0);
        const reconciledOnHoldPayable = onHoldBreakdown.reduce((s, d) => s + (d.withheldAmount || d.totalPayable || 0), 0);
        const maxOnHoldCount = Math.max(...onHoldBreakdown.map(d => d.onHoldCount || d.customerCount || 0), 1);
        const maxWithheldAmount = Math.max(...onHoldBreakdown.map(d => d.withheldAmount || d.totalPayable || 0), 1);
        const isOnHoldCountsMatch = onHoldCount === reconciledOnHoldCount;
        const isOnHoldAmountsMatch = Math.abs(totalOnHoldAmount - reconciledOnHoldPayable) < 1.0;
        const isOnHoldReconciled = isOnHoldCountsMatch && (onHoldCount === 0 || isOnHoldAmountsMatch);

        // Multi-Payments breakdown
        const DEFAULT_MULTI_ROWS = divisionOrder.map(d => ({ division: d, customerCount: 0, recordCount: 0, percentage: 0, recordPercentage: 0 }));
        const rawMultiBreakdown = Array.isArray(summary.multiDivisionBreakdown) && summary.multiDivisionBreakdown.length > 0
          ? summary.multiDivisionBreakdown : DEFAULT_MULTI_ROWS;
        const multiBreakdown = sortDivisions(rawMultiBreakdown);
        const reconciledMultiCustomersCount = multiBreakdown.reduce((s, d) => s + (d.customerCount || d.multiPaymentCustomersCount || 0), 0);
        const reconciledMultiRecordsCount = multiBreakdown.reduce((s, d) => s + (d.recordCount || d.multiPaymentCount || 0), 0);
        const maxMultiCustomerCount = Math.max(...multiBreakdown.map(d => d.customerCount || d.multiPaymentCustomersCount || 0), 1);
        const isMultiCustomersMatch = multiPaymentCustomersCount === reconciledMultiCustomersCount;
        const isMultiRecordsMatch = multiPaymentRecordsCount === reconciledMultiRecordsCount;
        const isMultiReconciled = isMultiCustomersMatch && isMultiRecordsMatch;

        const relevantRecords = customersData.content.filter(modalConfig.filterPredicate);

        return (
          <div
            role="dialog"
            aria-modal="true"
            style={{
              position: 'fixed',
              top: 0, left: 0, right: 0, bottom: 0,
              background: 'rgba(0, 0, 0, 0.82)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 99999,
              padding: '1.5rem'
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSummaryModalCard(null);
            }}
          >
            <div style={{
              background: '#FFFFFF',
              border: '1px solid var(--border-color)',
              borderRadius: '16px',
              width: '100%',
              maxWidth: '960px',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 24px 60px -18px rgba(15, 23, 42, 0.35)'
            }}>
              {/* Modal Header */}
              <div style={{
                padding: '1.25rem 1.75rem',
                borderBottom: '1px solid var(--border-color)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#F8FAFC'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '10px',
                    background: modalConfig.badgeColor,
                    border: `1px solid ${modalConfig.badgeBorder}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    {modalConfig.icon}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                        {modalConfig.title}
                      </h3>
                      <span style={{
                        padding: '0.15rem 0.6rem',
                        borderRadius: '999px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        background: modalConfig.badgeColor,
                        color: modalConfig.badgeText,
                        border: `1px solid ${modalConfig.badgeBorder}`
                      }}>
                        {isDivisionSummaryModal ? 'Division-Wise Summary' : 'Summary Breakdown'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                      Scope: <strong style={{ color: '#0369A1' }}>{billingPeriod === 'ALL' ? 'All Months' : billingPeriod}</strong> • Division: <strong style={{ color: '#0369A1' }}>{division}</strong>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => setSummaryModalCard(null)}
                  className="modal-close-btn"
                  title="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Body (Scrollable) */}
              {isTotalCustomersModal ? (
                <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Hero Stat: Prominent Total Customers Display */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'nowrap',
                    gap: '1rem'
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{
                        fontSize: '0.72rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: 'var(--text-secondary)',
                        fontWeight: 700
                      }}>
                        Total Registered Solar Producers
                      </span>
                      <div style={{
                        fontSize: '2.3rem',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                        marginTop: '0.15rem',
                        letterSpacing: '-0.02em',
                        lineHeight: 1.1
                      }}>
                        {totalCustomersCount.toLocaleString()}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Active canonical solar producers in {billingPeriod === 'ALL' ? 'all months' : billingPeriod} • Division scope: <strong style={{ color: '#0369A1' }}>{division}</strong>
                      </div>
                    </div>

                    <div style={{
                      background: '#F8FAFC',
                      border: '1px solid var(--border-color)',
                      borderRadius: '10px',
                      padding: '0.65rem 0.95rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      minWidth: '220px',
                      flexShrink: 0
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.76rem', color: '#047857', fontWeight: 700 }}>
                        <CheckCircle2 size={14} style={{ color: '#047857' }} />
                        <span>Reconciliation Verified</span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                        Sum of Divisions: <strong style={{ color: 'var(--text-primary)' }}>{reconciledSum.toLocaleString()}</strong> of <strong style={{ color: 'var(--text-primary)' }}>{totalCustomersCount.toLocaleString()}</strong>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        5 Eastern Province Divisions Reconciled
                      </div>
                    </div>
                  </div>

                  {/* Division Summary Cards */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Division-Wise Customer Count
                      </div>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        5 Operating Divisions
                      </span>
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                      gap: '0.65rem'
                    }}>
                      {divisionBreakdown.map((d) => {
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const pct = d.percentage != null
                          ? d.percentage
                          : (totalCustomersCount > 0 ? ((d.customerCount || 0) / totalCustomersCount * 100) : 0);

                        return (
                          <div
                            key={d.division}
                            style={{
                              background: '#FFFFFF',
                              border: isCurrentDiv ? '1.5px solid #2563EB' : '1px solid var(--border-color)',
                              borderRadius: '10px',
                              padding: '0.75rem 0.65rem',
                              boxShadow: isCurrentDiv ? '0 4px 12px rgba(37, 99, 235, 0.12)' : 'var(--shadow-xs)',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '120px',
                              minWidth: 0,
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {d.division}
                              </span>
                              {isCurrentDiv && (
                                <span style={{
                                  fontSize: '0.6rem',
                                  fontWeight: 700,
                                  background: '#EFF6FF',
                                  color: '#1D4ED8',
                                  border: '1px solid #BFDBFE',
                                  borderRadius: '4px',
                                  padding: '1px 4px',
                                  flexShrink: 0
                                }}>
                                  Active
                                </span>
                              )}
                            </div>

                            <div style={{ margin: '0.25rem 0' }}>
                              <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                                {(d.customerCount || 0).toLocaleString()}
                              </div>
                              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 500, marginTop: '0.15rem' }}>
                                Registered Producers
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '0.2rem', borderTop: '1px solid #F1F5F9' }}>
                              <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                                Share
                              </span>
                              <span style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                color: '#1D4ED8',
                                background: '#EFF6FF',
                                borderRadius: '4px',
                                padding: '0.05rem 0.35rem',
                                border: '1px solid #DBEAFE',
                                flexShrink: 0
                              }}>
                                {pct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Compact Horizontal Bar Chart */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1.15rem 1.35rem',
                    boxShadow: 'var(--shadow-xs)'
                  }}>
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '0.9rem',
                      paddingBottom: '0.6rem',
                      borderBottom: '1px solid #F1F5F9'
                    }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Division Distribution Comparison
                        </h4>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          Comparative ratio of solar producers across Eastern Province divisions
                        </div>
                      </div>
                      <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        fontSize: '0.74rem',
                        fontWeight: 600,
                        color: '#047857',
                        background: '#ECFDF5',
                        border: '1px solid #A7F3D0',
                        borderRadius: '6px',
                        padding: '0.2rem 0.55rem'
                      }}>
                        <CheckCircle2 size={13} style={{ color: '#047857' }} />
                        <span>Reconciled: {reconciledSum.toLocaleString()}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {divisionBreakdown.map((d, idx) => {
                        const pct = d.percentage != null
                          ? d.percentage
                          : (totalCustomersCount > 0 ? ((d.customerCount || 0) / totalCustomersCount * 100) : 0);
                        const barWidth = maxDivisionCount > 0 ? Math.round(((d.customerCount || 0) / maxDivisionCount) * 100) : 0;
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();

                        const barColors = ['#1D4ED8', '#2563EB', '#3B82F6', '#60A5FA', '#93C5FD'];
                        const barColor = barColors[idx % barColors.length];

                        return (
                          <div
                            key={d.division}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '110px 1fr 140px',
                              alignItems: 'center',
                              gap: '0.85rem'
                            }}
                          >
                            <div style={{
                              fontSize: '0.82rem',
                              fontWeight: isCurrentDiv ? 700 : 600,
                              color: isCurrentDiv ? '#1D4ED8' : 'var(--text-secondary)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.35rem'
                            }}>
                              <span>{d.division}</span>
                              {isCurrentDiv && (
                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#2563EB' }} />
                              )}
                            </div>

                            <div style={{
                              background: '#F1F5F9',
                              height: '10px',
                              borderRadius: '6px',
                              overflow: 'hidden',
                              position: 'relative'
                            }}>
                              <div style={{
                                width: `${barWidth}%`,
                                height: '100%',
                                background: barColor,
                                borderRadius: '6px',
                                transition: 'width 0.4s ease'
                              }} />
                            </div>

                            <div style={{
                              display: 'flex',
                              justifyContent: 'flex-end',
                              alignItems: 'center',
                              gap: '0.45rem',
                              fontSize: '0.82rem'
                            }}>
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
                                {(d.customerCount || 0).toLocaleString()}
                              </strong>
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.74rem', fontWeight: 500, minWidth: '46px', textAlign: 'right' }}>
                                ({pct.toFixed(1)}%)
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : isPaymentReadyModal ? (
                /* ── PAYMENT READY – Division-Wise Summary ───────────────── */
                <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Hero: Total Payment Ready & Payable */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'nowrap',
                    gap: '1rem'
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{
                        fontSize: '0.72rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: '#047857',
                        fontWeight: 700
                      }}>
                        Verified Eligible for Disbursement
                      </span>
                      <div style={{
                        fontSize: '2.3rem',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                        marginTop: '0.15rem',
                        letterSpacing: '-0.02em',
                        lineHeight: 1.1
                      }}>
                        {paymentReadyCount.toLocaleString()}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Producers cleared all 11 verification gates in {billingPeriod === 'ALL' ? 'all months' : billingPeriod} • Division: <strong style={{ color: '#0369A1' }}>{division}</strong>
                      </div>
                    </div>

                    <div style={{
                      background: '#F0FDF4',
                      border: '1px solid #BBF7D0',
                      borderRadius: '10px',
                      padding: '0.65rem 0.95rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      minWidth: '220px',
                      flexShrink: 0
                    }}>
                      <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#047857', fontWeight: 700 }}>
                        Total Ready Payable
                      </div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#047857', letterSpacing: '-0.01em' }}>
                        {formatLKR(totalPayableAmount)}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.74rem', color: '#065F46', fontWeight: 600, marginTop: '0.15rem' }}>
                        <CheckCircle2 size={13} style={{ color: '#047857' }} />
                        <span>11 of 11 Verification Gates Passed</span>
                      </div>
                    </div>
                  </div>

                  {/* Division Summary Cards */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Division-Wise Payment Ready Summary
                      </div>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>5 Eastern Province Divisions</span>
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                      gap: '0.65rem'
                    }}>
                      {readyBreakdown.map((d) => {
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const pct = paymentReadyCount > 0
                          ? ((d.readyCount || 0) / paymentReadyCount * 100) : 0;

                        return (
                          <div
                            key={d.division}
                            style={{
                              background: '#FFFFFF',
                              border: isCurrentDiv ? '1.5px solid #059669' : '1px solid var(--border-color)',
                              borderRadius: '10px',
                              padding: '0.75rem 0.65rem',
                              boxShadow: isCurrentDiv ? '0 4px 12px rgba(5, 150, 105, 0.12)' : 'var(--shadow-xs)',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '120px',
                              minWidth: 0,
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {d.division}
                              </span>
                              {isCurrentDiv && (
                                <span style={{
                                  fontSize: '0.6rem', fontWeight: 700,
                                  background: '#ECFDF5', color: '#065F46',
                                  border: '1px solid #A7F3D0', borderRadius: '4px', padding: '1px 4px',
                                  flexShrink: 0
                                }}>Active</span>
                              )}
                            </div>

                            <div style={{ margin: '0.25rem 0' }}>
                              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#047857', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                                {(d.readyCount || 0).toLocaleString()}
                              </div>
                              <div style={{ fontSize: '0.7rem', color: '#065F46', fontWeight: 600, marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {formatLKR(d.totalPayable || 0)}
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.2rem', borderTop: '1px solid #F1F5F9' }}>
                              <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>Share</span>
                              <span style={{
                                fontSize: '0.7rem', fontWeight: 700,
                                color: '#047857', background: '#ECFDF5',
                                borderRadius: '4px', padding: '0.05rem 0.35rem',
                                border: '1px solid #BBF7D0',
                                flexShrink: 0
                              }}>
                                {pct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Horizontal Bar Chart */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1.15rem 1.35rem',
                    boxShadow: 'var(--shadow-xs)'
                  }}>
                    <div style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      marginBottom: '0.9rem', paddingBottom: '0.6rem', borderBottom: '1px solid #F1F5F9'
                    }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Payment Ready Distribution
                        </h4>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          Payment-ready producers by division with settlement amounts
                        </div>
                      </div>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                        fontSize: '0.74rem', fontWeight: 600, color: '#047857',
                        background: '#ECFDF5', border: '1px solid #A7F3D0',
                        borderRadius: '6px', padding: '0.2rem 0.55rem'
                      }}>
                        <CheckCircle2 size={13} style={{ color: '#047857' }} />
                        <span>Reconciled: {reconciledReadyCount.toLocaleString()}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {readyBreakdown.map((d, idx) => {
                        const barWidth = maxReadyCount > 0 ? Math.round(((d.readyCount || 0) / maxReadyCount) * 100) : 0;
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const pct = paymentReadyCount > 0 ? ((d.readyCount || 0) / paymentReadyCount * 100) : 0;
                        const greenShades = ['#047857', '#059669', '#10B981', '#34D399', '#6EE7B7'];
                        const barColor = greenShades[idx % greenShades.length];

                        return (
                          <div key={d.division} style={{
                            display: 'grid',
                            gridTemplateColumns: '110px 1fr 180px',
                            alignItems: 'center',
                            gap: '0.85rem'
                          }}>
                            <div style={{
                              fontSize: '0.82rem',
                              fontWeight: isCurrentDiv ? 700 : 600,
                              color: isCurrentDiv ? '#047857' : 'var(--text-secondary)',
                              display: 'flex', alignItems: 'center', gap: '0.35rem'
                            }}>
                              <span>{d.division}</span>
                              {isCurrentDiv && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />}
                            </div>

                            <div style={{
                              background: '#F1F5F9', height: '10px',
                              borderRadius: '6px', overflow: 'hidden'
                            }}>
                              <div style={{
                                width: `${barWidth}%`, height: '100%',
                                background: barColor, borderRadius: '6px',
                                transition: 'width 0.4s ease'
                              }} />
                            </div>

                            <div style={{
                              display: 'flex', justifyContent: 'flex-end',
                              alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem'
                            }}>
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
                                {(d.readyCount || 0).toLocaleString()}
                              </strong>
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', minWidth: '40px', textAlign: 'right' }}>
                                ({pct.toFixed(1)}%)
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : isPaymentOnHoldModal ? (
                /* ── PAYMENT ON HOLD – Division-Wise Summary ───────────────── */
                <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Hero: Total Payment On Hold & Withheld Balance */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'nowrap',
                    gap: '1rem'
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{
                        fontSize: '0.72rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: '#B45309',
                        fontWeight: 700
                      }}>
                        Withheld by Blocking Validations
                      </span>
                      <div style={{
                        fontSize: '2.3rem',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                        marginTop: '0.15rem',
                        letterSpacing: '-0.02em',
                        lineHeight: 1.1
                      }}>
                        {onHoldCount.toLocaleString()}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Producers with active payment holds or failed validation gates in {billingPeriod === 'ALL' ? 'all months' : billingPeriod} • Division: <strong style={{ color: '#0369A1' }}>{division}</strong>
                      </div>
                    </div>

                    <div style={{
                      background: '#FFFBEB',
                      border: '1px solid #FDE68A',
                      borderRadius: '10px',
                      padding: '0.65rem 0.95rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      minWidth: '220px',
                      flexShrink: 0
                    }}>
                      <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#92400E', fontWeight: 700 }}>
                        Total Withheld Balance
                      </div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#B45309', letterSpacing: '-0.01em' }}>
                        {formatLKR(totalOnHoldAmount)}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.74rem', color: '#92400E', fontWeight: 600, marginTop: '0.15rem' }}>
                        <AlertTriangle size={13} style={{ color: '#D97706' }} />
                        <span>Withheld Pending Issue Resolution</span>
                      </div>
                    </div>
                  </div>

                  {/* Division Summary Cards */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Division-Wise Payment On Hold Summary
                      </div>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>5 Eastern Province Divisions</span>
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                      gap: '0.65rem'
                    }}>
                      {onHoldBreakdown.map((d) => {
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const count = Number(d.onHoldCount || d.customerCount || 0);
                        const payable = Number(d.withheldAmount || d.totalPayable || 0);
                        const pct = onHoldCount > 0 ? (count / onHoldCount * 100) : 0;

                        return (
                          <div
                            key={d.division}
                            style={{
                              background: '#FFFFFF',
                              border: isCurrentDiv ? '1.5px solid #D97706' : '1px solid var(--border-color)',
                              borderRadius: '10px',
                              padding: '0.75rem 0.65rem',
                              boxShadow: isCurrentDiv ? '0 4px 12px rgba(217, 119, 6, 0.12)' : 'var(--shadow-xs)',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '120px',
                              minWidth: 0,
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {d.division}
                              </span>
                              {isCurrentDiv && (
                                <span style={{
                                  fontSize: '0.6rem', fontWeight: 700,
                                  background: '#FFFBEB', color: '#92400E',
                                  border: '1px solid #FDE68A', borderRadius: '4px', padding: '1px 4px',
                                  flexShrink: 0
                                }}>Active</span>
                              )}
                            </div>

                            <div style={{ margin: '0.25rem 0' }}>
                              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#B45309', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                                {count.toLocaleString()}
                              </div>
                              <div style={{ fontSize: '0.7rem', color: '#92400E', fontWeight: 600, marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {formatLKR(payable)}
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.2rem', borderTop: '1px solid #F1F5F9' }}>
                              <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>Share</span>
                              <span style={{
                                fontSize: '0.7rem', fontWeight: 700,
                                color: '#92400E', background: '#FFFBEB',
                                borderRadius: '4px', padding: '0.05rem 0.35rem',
                                border: '1px solid #FDE68A',
                                flexShrink: 0
                              }}>
                                {pct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Horizontal Bar Chart */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1.15rem 1.35rem',
                    boxShadow: 'var(--shadow-xs)'
                  }}>
                    <div style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      marginBottom: '0.9rem', paddingBottom: '0.6rem', borderBottom: '1px solid #F1F5F9'
                    }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Payment On Hold Distribution
                        </h4>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          Withheld producers by division with pending liabilities
                        </div>
                      </div>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                        fontSize: '0.74rem', fontWeight: 600,
                        color: isOnHoldReconciled ? '#92400E' : '#B91C1C',
                        background: isOnHoldReconciled ? '#FFFBEB' : '#FEF2F2',
                        border: isOnHoldReconciled ? '1px solid #FDE68A' : '1px solid #FECACA',
                        borderRadius: '6px', padding: '0.2rem 0.55rem'
                      }}>
                        {isOnHoldReconciled ? (
                          <>
                            <CheckCircle2 size={13} style={{ color: '#D97706' }} />
                            <span>Reconciled: {reconciledOnHoldCount.toLocaleString()}</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={13} style={{ color: '#DC2626' }} />
                            <span>Unreconciled ({Math.abs(onHoldCount - reconciledOnHoldCount)} delta)</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {onHoldBreakdown.map((d, idx) => {
                        const count = Number(d.onHoldCount || d.customerCount || 0);
                        const payable = Number(d.withheldAmount || d.totalPayable || 0);
                        const barWidth = maxOnHoldCount > 0 ? Math.round((count / maxOnHoldCount) * 100) : 0;
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const pct = onHoldCount > 0 ? (count / onHoldCount * 100) : 0;
                        const warmShades = ['#D97706', '#EA580C', '#F59E0B', '#F97316', '#C2410C'];
                        const barColor = warmShades[idx % warmShades.length];

                        return (
                          <div key={d.division} style={{
                            display: 'grid',
                            gridTemplateColumns: '100px 1fr 240px',
                            alignItems: 'center',
                            gap: '0.85rem'
                          }}>
                            <div style={{
                              fontSize: '0.82rem',
                              fontWeight: isCurrentDiv ? 700 : 600,
                              color: isCurrentDiv ? '#B45309' : 'var(--text-secondary)',
                              display: 'flex', alignItems: 'center', gap: '0.35rem'
                            }}>
                              <span>{d.division}</span>
                              {isCurrentDiv && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#D97706' }} />}
                            </div>

                            <div style={{
                              background: '#F1F5F9', height: '10px',
                              borderRadius: '6px', overflow: 'hidden'
                            }}>
                              <div style={{
                                width: `${barWidth}%`, height: '100%',
                                background: barColor, borderRadius: '6px',
                                transition: 'width 0.4s ease'
                              }} />
                            </div>

                            <div style={{
                              display: 'flex', justifyContent: 'flex-end',
                              alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem',
                              whiteSpace: 'nowrap'
                            }}>
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                {count.toLocaleString()}
                              </strong>
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', minWidth: '40px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                ({pct.toFixed(1)}%)
                              </span>
                              <span style={{ color: '#92400E', fontSize: '0.74rem', fontWeight: 600, minWidth: '95px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {formatLKR(payable)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : isTotalPayableModal ? (
                /* ── TOTAL READY PAYABLE – Division-Wise Summary ─────────── */
                <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Hero: Total Ready Payable & Eligible Payees */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'nowrap',
                    gap: '1rem'
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{
                        fontSize: '0.72rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: '#0284C7',
                        fontWeight: 700
                      }}>
                        Net Approved Settlement Capital
                      </span>
                      <div style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                        marginTop: '0.15rem',
                        letterSpacing: '-0.02em',
                        lineHeight: 1.1
                      }}>
                        {formatLKR(totalPayableAmount)}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Aggregated ready settlement capital in {billingPeriod === 'ALL' ? 'all months' : billingPeriod} • Division scope: <strong style={{ color: '#0369A1' }}>{division}</strong>
                      </div>
                    </div>

                    <div style={{
                      background: '#F0F9FF',
                      border: '1px solid #BAE6FD',
                      borderRadius: '10px',
                      padding: '0.65rem 0.95rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      minWidth: '220px',
                      flexShrink: 0
                    }}>
                      <div style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#0369A1', fontWeight: 700 }}>
                        Eligible Ready Producers
                      </div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#0284C7', letterSpacing: '-0.01em' }}>
                        {paymentReadyCount.toLocaleString()}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', color: '#0369A1', fontWeight: 600, marginTop: '0.1rem' }}>
                        <CheckCircle2 size={13} style={{ color: '#0284C7' }} />
                        <span>Verified & Cleared for Batching</span>
                      </div>
                    </div>
                  </div>

                  {/* Division Summary Cards */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.55rem' }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Division-Wise Ready Payable Summary
                      </div>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>5 Eastern Province Divisions</span>
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                      gap: '0.65rem'
                    }}>
                      {readyBreakdown.map((d) => {
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const payable = Number(d.totalPayable || 0);
                        const count = Number(d.readyCount || 0);
                        const payableSharePct = totalPayableAmount > 0 ? (payable / totalPayableAmount * 100) : 0;
                        const formattedPayable = Number(payable).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                        const amountFontSize = formattedPayable.length > 13 ? '0.88rem' : formattedPayable.length > 11 ? '0.94rem' : '1.05rem';

                        return (
                          <div
                            key={d.division}
                            style={{
                              background: '#FFFFFF',
                              border: isCurrentDiv ? '1.5px solid #0284C7' : '1px solid var(--border-color)',
                              borderRadius: '10px',
                              padding: '0.75rem 0.65rem',
                              boxShadow: isCurrentDiv ? '0 4px 12px rgba(2, 132, 199, 0.12)' : 'var(--shadow-xs)',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '120px',
                              minWidth: 0,
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {d.division}
                              </span>
                              {isCurrentDiv && (
                                <span style={{
                                  fontSize: '0.6rem', fontWeight: 700,
                                  background: '#F0F9FF', color: '#0369A1',
                                  border: '1px solid #BAE6FD', borderRadius: '4px', padding: '1px 4px',
                                  flexShrink: 0
                                }}>Active</span>
                              )}
                            </div>

                            <div style={{ margin: '0.35rem 0' }} title={formatLKR(payable)}>
                              <div style={{
                                display: 'flex',
                                alignItems: 'baseline',
                                gap: '0.2rem',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden'
                              }}>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#0369A1', flexShrink: 0 }}>LKR</span>
                                <span style={{
                                  fontSize: amountFontSize,
                                  fontWeight: 800,
                                  color: '#0284C7',
                                  letterSpacing: '-0.02em',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis'
                                }}>
                                  {formattedPayable}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.7rem', color: '#0369A1', fontWeight: 600, marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {count.toLocaleString()} Eligible Payees
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.2rem', borderTop: '1px solid #F1F5F9' }}>
                              <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>Share</span>
                              <span style={{
                                fontSize: '0.7rem', fontWeight: 700,
                                color: '#0369A1', background: '#F0F9FF',
                                borderRadius: '4px', padding: '0.05rem 0.35rem',
                                border: '1px solid #BAE6FD',
                                flexShrink: 0
                              }}>
                                {payableSharePct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Horizontal Bar Chart (Comparing division-wise payable amounts) */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)'
                  }}>
                    <div style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      marginBottom: '0.8rem', paddingBottom: '0.5rem', borderBottom: '1px solid #F1F5F9'
                    }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Ready Payable Distribution
                        </h4>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                          Division-wise comparison of approved net settlement capital
                        </div>
                      </div>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                        fontSize: '0.72rem', fontWeight: 600,
                        color: isPayableReconciled ? '#0369A1' : '#B91C1C',
                        background: isPayableReconciled ? '#F0F9FF' : '#FEF2F2',
                        border: isPayableReconciled ? '1px solid #BAE6FD' : '1px solid #FECACA',
                        borderRadius: '6px', padding: '0.2rem 0.55rem'
                      }}>
                        {isPayableReconciled ? (
                          <>
                            <CheckCircle2 size={13} style={{ color: '#0284C7' }} />
                            <span>Reconciled: {formatLKR(reconciledReadyPayable)}</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={13} style={{ color: '#DC2626' }} />
                            <span>Unreconciled ({formatLKR(Math.abs(totalPayableAmount - reconciledReadyPayable))} delta)</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                      {readyBreakdown.map((d, idx) => {
                        const payable = Number(d.totalPayable || 0);
                        const count = Number(d.readyCount || 0);
                        const barWidth = maxPayableAmount > 0 ? Math.round((payable / maxPayableAmount) * 100) : 0;
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const payableSharePct = totalPayableAmount > 0 ? (payable / totalPayableAmount * 100) : 0;
                        const cyanBlueShades = ['#0284C7', '#0369A1', '#0EA5E9', '#38BDF8', '#0284C7'];
                        const barColor = cyanBlueShades[idx % cyanBlueShades.length];

                        return (
                          <div key={d.division} style={{
                            display: 'grid',
                            gridTemplateColumns: '100px 1fr 265px',
                            alignItems: 'center',
                            gap: '0.85rem'
                          }}>
                            <div style={{
                              fontSize: '0.82rem',
                              fontWeight: isCurrentDiv ? 700 : 600,
                              color: isCurrentDiv ? '#0284C7' : 'var(--text-secondary)',
                              display: 'flex', alignItems: 'center', gap: '0.35rem'
                            }}>
                              <span>{d.division}</span>
                              {isCurrentDiv && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#0284C7' }} />}
                            </div>

                            <div style={{
                              background: '#F1F5F9', height: '10px',
                              borderRadius: '6px', overflow: 'hidden'
                            }}>
                              <div style={{
                                width: `${barWidth}%`, height: '100%',
                                background: barColor, borderRadius: '6px',
                                transition: 'width 0.4s ease'
                              }} />
                            </div>

                            <div style={{
                              display: 'flex', justifyContent: 'flex-end',
                              alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem',
                              whiteSpace: 'nowrap'
                            }}>
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                {formatLKR(payable)}
                              </strong>
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', minWidth: '40px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                ({payableSharePct.toFixed(1)}%)
                              </span>
                              <span style={{ color: '#0369A1', fontSize: '0.74rem', fontWeight: 600, minWidth: '85px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {count.toLocaleString()} Payees
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : isTotalOnHoldModal ? (
                /* ── TOTAL WITHHELD / ON HOLD – Division-Wise Summary ─────── */
                <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Hero: Total Withheld Financial Liability & Withheld Producers */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'nowrap',
                    gap: '1rem'
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{
                        fontSize: '0.72rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: '#DC2626',
                        fontWeight: 700
                      }}>
                        Withheld Financial Liability
                      </span>
                      <div style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                        marginTop: '0.15rem',
                        letterSpacing: '-0.02em',
                        lineHeight: 1.1
                      }}>
                        {formatLKR(totalOnHoldAmount)}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Aggregate value of payments withheld across 5 divisions in {billingPeriod === 'ALL' ? 'all months' : billingPeriod} • Division scope: <strong style={{ color: '#0369A1' }}>{division}</strong>
                      </div>
                    </div>

                    <div style={{
                      background: '#FEF2F2',
                      border: '1px solid #FECACA',
                      borderRadius: '10px',
                      padding: '0.65rem 0.95rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      minWidth: '220px',
                      flexShrink: 0
                    }}>
                      <div style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#991B1B', fontWeight: 700 }}>
                        Withheld Producers
                      </div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#DC2626', letterSpacing: '-0.01em' }}>
                        {onHoldCount.toLocaleString()}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', color: '#991B1B', fontWeight: 600, marginTop: '0.1rem' }}>
                        <Lock size={13} style={{ color: '#DC2626' }} />
                        <span>Strictly Locked Under Disbursement Guard</span>
                      </div>
                    </div>
                  </div>

                  {/* Division Summary Cards */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.55rem' }}>
                      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Division-Wise Withheld Balance Summary
                      </div>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>5 Eastern Province Divisions</span>
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                      gap: '0.65rem'
                    }}>
                      {onHoldBreakdown.map((d) => {
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const payable = Number(d.withheldAmount || d.totalPayable || 0);
                        const count = Number(d.onHoldCount || d.customerCount || 0);
                        const withheldSharePct = totalOnHoldAmount > 0 ? (payable / totalOnHoldAmount * 100) : 0;
                        const formattedPayable = Number(payable).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                        const amountFontSize = formattedPayable.length > 13 ? '0.88rem' : formattedPayable.length > 11 ? '0.94rem' : '1.05rem';

                        return (
                          <div
                            key={d.division}
                            style={{
                              background: '#FFFFFF',
                              border: isCurrentDiv ? '1.5px solid #DC2626' : '1px solid var(--border-color)',
                              borderRadius: '10px',
                              padding: '0.75rem 0.65rem',
                              boxShadow: isCurrentDiv ? '0 4px 12px rgba(220, 38, 38, 0.12)' : 'var(--shadow-xs)',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '120px',
                              minWidth: 0,
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {d.division}
                              </span>
                              {isCurrentDiv && (
                                <span style={{
                                  fontSize: '0.6rem', fontWeight: 700,
                                  background: '#FEF2F2', color: '#991B1B',
                                  border: '1px solid #FECACA', borderRadius: '4px', padding: '1px 4px',
                                  flexShrink: 0
                                }}>Active</span>
                              )}
                            </div>

                            <div style={{ margin: '0.35rem 0' }} title={formatLKR(payable)}>
                              <div style={{
                                display: 'flex',
                                alignItems: 'baseline',
                                gap: '0.2rem',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden'
                              }}>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#991B1B', flexShrink: 0 }}>LKR</span>
                                <span style={{
                                  fontSize: amountFontSize,
                                  fontWeight: 800,
                                  color: '#DC2626',
                                  letterSpacing: '-0.02em',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis'
                                }}>
                                  {formattedPayable}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.7rem', color: '#991B1B', fontWeight: 600, marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {count.toLocaleString()} Withheld Producers
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.2rem', borderTop: '1px solid #F1F5F9' }}>
                              <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>Share</span>
                              <span style={{
                                fontSize: '0.7rem', fontWeight: 700,
                                color: '#991B1B', background: '#FEF2F2',
                                borderRadius: '4px', padding: '0.05rem 0.35rem',
                                border: '1px solid #FECACA',
                                flexShrink: 0
                              }}>
                                {withheldSharePct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Horizontal Bar Chart (Comparing division-wise withheld amounts) */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)'
                  }}>
                    <div style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      marginBottom: '0.8rem', paddingBottom: '0.5rem', borderBottom: '1px solid #F1F5F9'
                    }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Total Withheld Balance Distribution
                        </h4>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                          Division-wise comparison of withheld financial liabilities
                        </div>
                      </div>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                        fontSize: '0.72rem', fontWeight: 600,
                        color: isOnHoldReconciled ? '#991B1B' : '#B91C1C',
                        background: isOnHoldReconciled ? '#FEF2F2' : '#FEF2F2',
                        border: isOnHoldReconciled ? '1px solid #FECACA' : '1px solid #FECACA',
                        borderRadius: '6px', padding: '0.2rem 0.55rem'
                      }}>
                        {isOnHoldReconciled ? (
                          <>
                            <CheckCircle2 size={13} style={{ color: '#DC2626' }} />
                            <span>Reconciled: {formatLKR(reconciledOnHoldPayable)}</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={13} style={{ color: '#DC2626' }} />
                            <span>Unreconciled ({formatLKR(Math.abs(totalOnHoldAmount - reconciledOnHoldPayable))} delta)</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                      {onHoldBreakdown.map((d, idx) => {
                        const payable = Number(d.withheldAmount || d.totalPayable || 0);
                        const count = Number(d.onHoldCount || d.customerCount || 0);
                        const barWidth = maxWithheldAmount > 0 ? Math.round((payable / maxWithheldAmount) * 100) : 0;
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const withheldSharePct = totalOnHoldAmount > 0 ? (payable / totalOnHoldAmount * 100) : 0;
                        const redShades = ['#DC2626', '#B91C1C', '#EF4444', '#F87171', '#991B1B'];
                        const barColor = redShades[idx % redShades.length];

                        return (
                          <div key={d.division} style={{
                            display: 'grid',
                            gridTemplateColumns: '100px 1fr 265px',
                            alignItems: 'center',
                            gap: '0.85rem'
                          }}>
                            <div style={{
                              fontSize: '0.82rem',
                              fontWeight: isCurrentDiv ? 700 : 600,
                              color: isCurrentDiv ? '#DC2626' : 'var(--text-secondary)',
                              display: 'flex', alignItems: 'center', gap: '0.35rem'
                            }}>
                              <span>{d.division}</span>
                              {isCurrentDiv && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#DC2626' }} />}
                            </div>

                            <div style={{
                              background: '#F1F5F9', height: '10px',
                              borderRadius: '6px', overflow: 'hidden'
                            }}>
                              <div style={{
                                width: `${barWidth}%`, height: '100%',
                                background: barColor, borderRadius: '6px',
                                transition: 'width 0.4s ease'
                              }} />
                            </div>

                            <div style={{
                              display: 'flex', justifyContent: 'flex-end',
                              alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem',
                              whiteSpace: 'nowrap'
                            }}>
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                {formatLKR(payable)}
                              </strong>
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', minWidth: '40px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                ({withheldSharePct.toFixed(1)}%)
                              </span>
                              <span style={{ color: '#991B1B', fontSize: '0.74rem', fontWeight: 600, minWidth: '85px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {count.toLocaleString()} Producers
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : isMultiPaymentsModal ? (
                /* ── MULTI-PAYMENTS – Division-Wise Summary ───────────────── */
                <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {/* Hero: Multi-Payment Customers & Records */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1rem 1.25rem',
                    boxShadow: 'var(--shadow-xs)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'nowrap',
                    gap: '1rem'
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{
                        fontSize: '0.72rem',
                        textTransform: 'uppercase',
                        letterSpacing: '0.06em',
                        color: '#4338CA',
                        fontWeight: 700
                      }}>
                        Customers with Multiple Payments
                      </span>
                      <div style={{
                        fontSize: '2.2rem',
                        fontWeight: 800,
                        color: 'var(--text-primary)',
                        marginTop: '0.15rem',
                        letterSpacing: '-0.02em',
                        lineHeight: 1.1
                      }}>
                        {multiPaymentCustomersCount.toLocaleString()}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.25rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Producers with multiple active payment records in {billingPeriod === 'ALL' ? 'all months' : billingPeriod} • Division scope: <strong style={{ color: '#0369A1' }}>{division}</strong>
                      </div>
                    </div>

                    <div style={{
                      background: '#EEF2FF',
                      border: '1px solid #C7D2FE',
                      borderRadius: '10px',
                      padding: '0.65rem 0.95rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem',
                      minWidth: '220px',
                      flexShrink: 0
                    }}>
                      <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#4338CA', fontWeight: 700 }}>
                        Total Payment Records
                      </div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#4338CA', letterSpacing: '-0.01em' }}>
                        {multiPaymentRecordsCount.toLocaleString()}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.74rem', color: '#4338CA', fontWeight: 600, marginTop: '0.15rem' }}>
                        <Layers size={13} style={{ color: '#4338CA' }} />
                        <span>Multiple Arrears / Released Payment Items</span>
                      </div>
                    </div>
                  </div>

                  {/* Division Summary Cards */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Division-Wise Multi-Payment Summary
                      </div>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>5 Eastern Province Divisions</span>
                    </div>

                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                      gap: '0.65rem'
                    }}>
                      {multiBreakdown.map((d) => {
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const custCount = Number(d.customerCount || d.multiPaymentCustomersCount || 0);
                        const recCount = Number(d.recordCount || d.multiPaymentCount || 0);
                        const custPct = multiPaymentCustomersCount > 0 ? (custCount / multiPaymentCustomersCount * 100) : 0;

                        return (
                          <div
                            key={d.division}
                            style={{
                              background: '#FFFFFF',
                              border: isCurrentDiv ? '1.5px solid #4338CA' : '1px solid var(--border-color)',
                              borderRadius: '10px',
                              padding: '0.75rem 0.65rem',
                              boxShadow: isCurrentDiv ? '0 4px 12px rgba(67, 56, 202, 0.12)' : 'var(--shadow-xs)',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              minHeight: '120px',
                              minWidth: 0,
                              transition: 'all 0.15s ease'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.25rem' }}>
                              <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {d.division}
                              </span>
                              {isCurrentDiv && (
                                <span style={{
                                  fontSize: '0.6rem', fontWeight: 700,
                                  background: '#EEF2FF', color: '#4338CA',
                                  border: '1px solid #C7D2FE', borderRadius: '4px', padding: '1px 4px',
                                  flexShrink: 0
                                }}>Active</span>
                              )}
                            </div>

                            <div style={{ margin: '0.25rem 0' }}>
                              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#4338CA', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                                {custCount.toLocaleString()}
                              </div>
                              <div style={{ fontSize: '0.7rem', color: '#4338CA', fontWeight: 600, marginTop: '0.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {recCount.toLocaleString()} Records
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.2rem', borderTop: '1px solid #F1F5F9' }}>
                              <span style={{ fontSize: '0.66rem', color: 'var(--text-secondary)' }}>Share</span>
                              <span style={{
                                fontSize: '0.7rem', fontWeight: 700,
                                color: '#4338CA', background: '#EEF2FF',
                                borderRadius: '4px', padding: '0.05rem 0.35rem',
                                border: '1px solid #C7D2FE',
                                flexShrink: 0
                              }}>
                                {custPct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Horizontal Bar Chart (Comparing multi-payment customers by division) */}
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    padding: '1.15rem 1.35rem',
                    boxShadow: 'var(--shadow-xs)'
                  }}>
                    <div style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      marginBottom: '0.9rem', paddingBottom: '0.6rem', borderBottom: '1px solid #F1F5F9'
                    }}>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Multi-Payment Customers Distribution
                        </h4>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          Division-wise comparison of producers with multiple payment disbursements
                        </div>
                      </div>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
                        fontSize: '0.74rem', fontWeight: 600,
                        color: isMultiReconciled ? '#4338CA' : '#B91C1C',
                        background: isMultiReconciled ? '#EEF2FF' : '#FEF2F2',
                        border: isMultiReconciled ? '1px solid #C7D2FE' : '1px solid #FECACA',
                        borderRadius: '6px', padding: '0.2rem 0.55rem'
                      }}>
                        {isMultiReconciled ? (
                          <>
                            <CheckCircle2 size={13} style={{ color: '#4338CA' }} />
                            <span>Reconciled: {reconciledMultiCustomersCount.toLocaleString()} Customers ({reconciledMultiRecordsCount.toLocaleString()} Records)</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={13} style={{ color: '#DC2626' }} />
                            <span>Unreconciled ({Math.abs(multiPaymentCustomersCount - reconciledMultiCustomersCount)} customer delta)</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      {multiBreakdown.map((d, idx) => {
                        const custCount = Number(d.customerCount || d.multiPaymentCustomersCount || 0);
                        const recCount = Number(d.recordCount || d.multiPaymentCount || 0);
                        const barWidth = maxMultiCustomerCount > 0 ? Math.round((custCount / maxMultiCustomerCount) * 100) : 0;
                        const isCurrentDiv = division !== 'ALL' && division.toLowerCase() === d.division.toLowerCase();
                        const custPct = multiPaymentCustomersCount > 0 ? (custCount / multiPaymentCustomersCount * 100) : 0;
                        const indigoShades = ['#4338CA', '#4F46E5', '#6366F1', '#818CF8', '#3730A3'];
                        const barColor = indigoShades[idx % indigoShades.length];

                        return (
                          <div key={d.division} style={{
                            display: 'grid',
                            gridTemplateColumns: '100px 1fr 240px',
                            alignItems: 'center',
                            gap: '0.85rem'
                          }}>
                            <div style={{
                              fontSize: '0.82rem',
                              fontWeight: isCurrentDiv ? 700 : 600,
                              color: isCurrentDiv ? '#4338CA' : 'var(--text-secondary)',
                              display: 'flex', alignItems: 'center', gap: '0.35rem'
                            }}>
                              <span>{d.division}</span>
                              {isCurrentDiv && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#4338CA' }} />}
                            </div>

                            <div style={{
                              background: '#F1F5F9', height: '10px',
                              borderRadius: '6px', overflow: 'hidden'
                            }}>
                              <div style={{
                                width: `${barWidth}%`, height: '100%',
                                background: barColor, borderRadius: '6px',
                                transition: 'width 0.4s ease'
                              }} />
                            </div>

                            <div style={{
                              display: 'flex', justifyContent: 'flex-end',
                              alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem',
                              whiteSpace: 'nowrap'
                            }}>
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                {custCount.toLocaleString()} {custCount === 1 ? 'Customer' : 'Customers'}
                              </strong>
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem', minWidth: '40px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                ({custPct.toFixed(1)}%)
                              </span>
                              <span style={{ color: '#4338CA', fontSize: '0.74rem', fontWeight: 600, minWidth: '75px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {recCount.toLocaleString()} Records
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ padding: '1.5rem 1.75rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
                  {/* Hero Stat & Description Banner */}
                  <div style={{
                    background: modalConfig.gradient,
                    border: `1px solid ${modalConfig.badgeBorder}`,
                    borderRadius: '12px',
                    padding: '1.25rem 1.5rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '1rem'
                  }}>
                    <div>
                      <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: modalConfig.badgeText, fontWeight: 700 }}>
                        {modalConfig.statLabel}
                      </span>
                      <div style={{ fontSize: '2.1rem', fontWeight: 900, color: 'var(--text-primary)', marginTop: '0.2rem', letterSpacing: '-0.02em' }}>
                        {modalConfig.stat}
                      </div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.4rem', maxWidth: '620px', lineHeight: '1.45' }}>
                        {modalConfig.description}
                      </div>
                    </div>
                  </div>

                  {/* Key Metrics Grid */}
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                    gap: '0.85rem'
                  }}>
                    {modalConfig.metrics.map((m, idx) => (
                      <div
                        key={idx}
                        style={{
                          background: '#FFFFFF',
                          border: '1px solid var(--border-color)',
                          borderRadius: '10px',
                          padding: '0.9rem 1.1rem',
                          boxShadow: 'var(--shadow-xs)'
                        }}
                      >
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
                          {m.label}
                        </div>
                        <div style={{ fontSize: '1.15rem', fontWeight: 800, color: m.color, marginTop: '0.25rem' }}>
                          {m.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Relevant Customer Records Section */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <FileText size={16} style={{ color: '#0369A1' }} />
                        <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                          Relevant Customer Records ({relevantRecords.length} on current page)
                        </h4>
                      </div>
                      {customersData.totalElements > 0 && (
                        <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          From {customersData.totalElements.toLocaleString()} loaded producers
                        </span>
                      )}
                    </div>

                    {relevantRecords.length === 0 ? (
                      <div style={{
                        background: '#F8FAFC',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        padding: '2.2rem 1.5rem',
                        textAlign: 'center',
                        color: 'var(--text-muted)'
                      }}>
                        <SlidersHorizontal size={32} style={{ margin: '0 auto 0.6rem', opacity: 0.35 }} />
                        <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                          No records on the current page match this specific category
                        </div>
                        <div style={{ fontSize: '0.8rem', marginTop: '0.35rem', maxWidth: '480px', margin: '0.35rem auto 0' }}>
                          The canonical count above reflects the complete dataset. Click below to switch the main table tab to view all matching records.
                        </div>
                      </div>
                    ) : (
                      <div style={{
                        background: '#FFFFFF',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        overflow: 'hidden'
                      }}>
                        <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                            <thead style={{ position: 'sticky', top: 0, background: '#F1F5F9', zIndex: 1 }}>
                              <tr style={{ color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-color)', textAlign: 'left', textTransform: 'uppercase', fontSize: '0.72rem' }}>
                                <th style={{ padding: '0.65rem 0.85rem' }}>Account No</th>
                                <th style={{ padding: '0.65rem 0.85rem' }}>Customer Name</th>
                                <th style={{ padding: '0.65rem 0.85rem' }}>Solar Type</th>
                                <th style={{ padding: '0.65rem 0.85rem' }}>Location</th>
                                <th style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>Total Payable</th>
                                <th style={{ padding: '0.65rem 0.85rem', textAlign: 'center' }}>Status</th>
                                <th style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {relevantRecords.map((c, i) => {
                                const isReady = c.paymentStatus === 'READY' || c.isEligible;
                                const isHold = c.paymentStatus === 'ON_HOLD';
                                const isRev = c.paymentStatus === 'REVIEW';

                                let badgeBg = '#F1F5F9';
                                let badgeColor = 'var(--text-secondary)';
                                let badgeBorder = 'var(--border-color)';
                                if (isReady) {
                                  badgeBg = '#ECFDF5';
                                  badgeColor = '#047857';
                                  badgeBorder = '#A7F3D0';
                                } else if (isHold) {
                                  badgeBg = '#FFFBEB';
                                  badgeColor = '#92400E';
                                  badgeBorder = '#FDE68A';
                                } else if (isRev) {
                                  badgeBg = '#FAF5FF';
                                  badgeColor = '#7E22CE';
                                  badgeBorder = '#E9D5FF';
                                }

                                return (
                                  <tr
                                    key={c.accountNo || i}
                                    style={{
                                      borderBottom: '1px solid #E2E8F0',
                                      transition: 'background 0.15s ease'
                                    }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = '#F8FAFC'; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                                  >
                                    <td style={{ padding: '0.55rem 0.85rem', fontFamily: 'monospace', fontWeight: 700, color: '#0369A1' }}>
                                      {c.accountNo}
                                    </td>
                                    <td style={{ padding: '0.55rem 0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                      {c.customerName || '—'}
                                    </td>
                                    <td style={{ padding: '0.55rem 0.85rem', color: 'var(--text-secondary)' }}>
                                      {c.solarType || '—'}
                                    </td>
                                    <td style={{ padding: '0.55rem 0.85rem', color: 'var(--text-secondary)' }}>
                                      {c.division || c.branchCode || '—'}
                                    </td>
                                    <td style={{ padding: '0.55rem 0.85rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: isReady ? '#047857' : (isHold ? '#B45309' : 'var(--text-primary)') }}>
                                      {formatLKR(c.totalPayable)}
                                    </td>
                                    <td style={{ padding: '0.55rem 0.85rem', textAlign: 'center' }}>
                                      <span style={{
                                        padding: '0.15rem 0.5rem',
                                        borderRadius: '4px',
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        background: badgeBg,
                                        color: badgeColor,
                                        border: `1px solid ${badgeBorder}`
                                      }}>
                                        {c.paymentStatus || 'ON_HOLD'}
                                      </span>
                                    </td>
                                    <td style={{ padding: '0.55rem 0.85rem', textAlign: 'right' }}>
                                      <button
                                        onClick={() => {
                                          setSummaryModalCard(null);
                                          openCustomerDetails(c.accountNo, c.billingMonth, 'overview', c.recordKey);
                                        }}
                                        title="Inspect payment dossier"
                                        style={{
                                          background: '#EFF6FF',
                                          border: '1px solid #BFDBFE',
                                          color: '#1D4ED8',
                                          padding: '0.25rem 0.55rem',
                                          borderRadius: '6px',
                                          fontSize: '0.72rem',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.25rem'
                                        }}
                                      >
                                        <Eye size={12} />
                                        <span>Inspect</span>
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Modal Footer */}
              <div style={{
                padding: '1rem 1.75rem',
                borderTop: '1px solid var(--border-color)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#F8FAFC'
              }}>
                {isTotalCustomersModal ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    <CheckCircle2 size={15} style={{ color: '#047857' }} />
                    <span>Total Canonical Producers: <strong style={{ color: 'var(--text-primary)' }}>{totalCustomersCount.toLocaleString()}</strong> • Reconciled Division Sum: <strong style={{ color: '#1D4ED8' }}>{reconciledSum.toLocaleString()}</strong> (100.0%)</span>
                  </div>
                ) : isPaymentReadyModal ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    <CheckCircle2 size={15} style={{ color: '#047857' }} />
                    <span>Payment Ready: <strong style={{ color: 'var(--text-primary)' }}>{paymentReadyCount.toLocaleString()}</strong> • Division Sum: <strong style={{ color: '#047857' }}>{reconciledReadyCount.toLocaleString()}</strong> • Total Payable: <strong style={{ color: '#047857' }}>{formatLKR(reconciledReadyPayable)}</strong></span>
                  </div>
                ) : isPaymentOnHoldModal ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {isOnHoldReconciled ? (
                      <>
                        <CheckCircle2 size={15} style={{ color: '#B45309' }} />
                        <span>Payment On Hold: <strong style={{ color: 'var(--text-primary)' }}>{onHoldCount.toLocaleString()}</strong> • Reconciled Division Sum: <strong style={{ color: '#B45309' }}>{reconciledOnHoldCount.toLocaleString()}</strong> • Total Withheld: <strong style={{ color: '#B45309' }}>{formatLKR(reconciledOnHoldPayable)}</strong></span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={15} style={{ color: '#DC2626' }} />
                        <span>Payment On Hold: <strong style={{ color: 'var(--text-primary)' }}>{onHoldCount.toLocaleString()}</strong> • Division Sum: <strong style={{ color: '#DC2626' }}>{reconciledOnHoldCount.toLocaleString()}</strong> (Unreconciled) • Withheld Sum: <strong style={{ color: '#DC2626' }}>{formatLKR(reconciledOnHoldPayable)}</strong></span>
                      </>
                    )}
                  </div>
                ) : isTotalPayableModal ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {isPayableReconciled ? (
                      <>
                        <CheckCircle2 size={15} style={{ color: '#0284C7' }} />
                        <span>Total Ready Payable: <strong style={{ color: 'var(--text-primary)' }}>{formatLKR(totalPayableAmount)}</strong> • Reconciled Division Sum: <strong style={{ color: '#0284C7' }}>{formatLKR(reconciledReadyPayable)}</strong> • Eligible Payees: <strong style={{ color: '#0284C7' }}>{reconciledReadyCount.toLocaleString()}</strong></span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={15} style={{ color: '#DC2626' }} />
                        <span>Total Ready Payable: <strong style={{ color: 'var(--text-primary)' }}>{formatLKR(totalPayableAmount)}</strong> • Division Sum: <strong style={{ color: '#DC2626' }}>{formatLKR(reconciledReadyPayable)}</strong> (Unreconciled) • Payees Sum: <strong style={{ color: '#DC2626' }}>{reconciledReadyCount.toLocaleString()}</strong></span>
                      </>
                    )}
                  </div>
                ) : isTotalOnHoldModal ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {isOnHoldReconciled ? (
                      <>
                        <CheckCircle2 size={15} style={{ color: '#DC2626' }} />
                        <span>Total Withheld: <strong style={{ color: 'var(--text-primary)' }}>{formatLKR(totalOnHoldAmount)}</strong> • Reconciled Division Sum: <strong style={{ color: '#DC2626' }}>{formatLKR(reconciledOnHoldPayable)}</strong> • Withheld Producers: <strong style={{ color: '#DC2626' }}>{reconciledOnHoldCount.toLocaleString()}</strong></span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={15} style={{ color: '#DC2626' }} />
                        <span>Total Withheld: <strong style={{ color: 'var(--text-primary)' }}>{formatLKR(totalOnHoldAmount)}</strong> • Division Sum: <strong style={{ color: '#DC2626' }}>{formatLKR(reconciledOnHoldPayable)}</strong> (Unreconciled) • Producers Sum: <strong style={{ color: '#DC2626' }}>{reconciledOnHoldCount.toLocaleString()}</strong></span>
                      </>
                    )}
                  </div>
                ) : isMultiPaymentsModal ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {isMultiReconciled ? (
                      <>
                        <CheckCircle2 size={15} style={{ color: '#4338CA' }} />
                        <span>Multi-Payment Customers: <strong style={{ color: 'var(--text-primary)' }}>{multiPaymentCustomersCount.toLocaleString()}</strong> • Division Sum: <strong style={{ color: '#4338CA' }}>{reconciledMultiCustomersCount.toLocaleString()}</strong> • Total Records: <strong style={{ color: '#4338CA' }}>{reconciledMultiRecordsCount.toLocaleString()}</strong></span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={15} style={{ color: '#DC2626' }} />
                        <span>Multi-Payment Customers: <strong style={{ color: 'var(--text-primary)' }}>{multiPaymentCustomersCount.toLocaleString()}</strong> • Division Sum: <strong style={{ color: '#DC2626' }}>{reconciledMultiCustomersCount.toLocaleString()}</strong> (Unreconciled) • Records Sum: <strong style={{ color: '#DC2626' }}>{reconciledMultiRecordsCount.toLocaleString()}</strong></span>
                      </>
                    )}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Canonical Metric: <strong style={{ color: modalConfig.badgeText }}>{modalConfig.stat}</strong>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  {modalConfig.filterTab && (
                    <button
                      onClick={() => {
                        if (typeof modalConfig.onFilterClick === 'function') {
                          modalConfig.onFilterClick();
                        } else {
                          setActiveTab(modalConfig.filterTab);
                          setCurrentPage(0);
                          setSummaryModalCard(null);
                        }
                      }}
                      style={{
                        background: '#FFFFFF',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        padding: '0.5rem 1rem',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <Filter size={13} />
                      <span>{modalConfig.filterTabLabel}</span>
                    </button>
                  )}

                  <button
                    onClick={() => setSummaryModalCard(null)}
                    style={{
                      background: isDivisionSummaryModal ? '#0F172A' : '#FFFFFF',
                      border: isDivisionSummaryModal ? '1px solid #0F172A' : '1px solid var(--border-color)',
                      color: isDivisionSummaryModal ? '#FFFFFF' : 'var(--text-primary)',
                      padding: '0.5rem 1.25rem',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      transition: 'all 0.15s ease'
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default PaymentControlCenter;
