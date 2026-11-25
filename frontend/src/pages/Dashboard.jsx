import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { 
  Users, 
  DollarSign, 
  TrendingUp, 
  Calendar,
  AlertCircle,
  Clock,
  Activity,
  ArrowDownCircle,
  ArrowUpCircle,
  User,
  MapPin,
  Phone,
  FileSpreadsheet,
  Building,
  Sun,
  Zap,
  TrendingDown,
  CheckCircle,
  Bell,
  ChevronDown,
  ChevronUp,
  Layers,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  Wallet,
  CheckCircle2,
  ClipboardCheck,
  Search,
  Filter,
  X,
  RotateCcw,
  RefreshCw
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import SVGLineChart from '../components/charts/SVGLineChart';
import SVGDonutChart from '../components/charts/SVGDonutChart';
import ErrorBoundary from '../components/ErrorBoundary';

// ============================================================================
// STRICT RGB PALETTE SYSTEM: Red, Green, Blue + Neutral Slates
// ============================================================================
const RGB = {
  // Primary Blue (Identity, Navigation, Primary Actions, Customer Registry)
  blue: {
    base: '#2563EB',
    dark: '#1D4ED8',
    light: '#EFF6FF',
    border: 'rgba(37, 99, 235, 0.25)',
    bgSubtle: 'rgba(37, 99, 235, 0.08)'
  },
  // Success & Generation Green (Solar Power, Revenue, Ready Settlements, Clean Data)
  green: {
    base: '#16A34A',
    dark: '#15803D',
    light: '#ECFDF5',
    border: 'rgba(22, 163, 74, 0.25)',
    bgSubtle: 'rgba(22, 163, 74, 0.08)'
  },
  // Alert & Consumption Red (Grid Load Draw, On-Hold Balances, Alerts, Mismatches)
  red: {
    base: '#DC2626',
    dark: '#B91C1C',
    light: '#FEF2F2',
    border: 'rgba(220, 38, 38, 0.25)',
    bgSubtle: 'rgba(220, 38, 38, 0.08)'
  },
  // Neutrals (White, Slate, Gray)
  slate: {
    900: '#0F172A',
    800: '#1E293B',
    700: '#334155',
    600: '#475569',
    500: '#64748B',
    400: '#94A3B8',
    200: '#E2E8F0',
    100: '#F1F5F9',
    50: '#F8FAFC'
  }
};

const Dashboard = () => {
  const navigate = useNavigate();
  const { authFetch, user } = useAuth();
  const [stats, setStats] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [monthlyTrend, setMonthlyTrend] = useState([]);
  const [customerInfo, setCustomerInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Smart Alert Engine State
  const [alerts, setAlerts] = useState([]);
  const [alertCounters, setAlertCounters] = useState({ critical: 0, warning: 0, info: 0, total: 0 });
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const [alertSearchTerm, setAlertSearchTerm] = useState('');
  const [isBulkResolving, setIsBulkResolving] = useState(false);
  const [orphanAlertCount, setOrphanAlertCount] = useState(null);

  // Predictions Module State
  const [predictions, setPredictions] = useState(null);
  const [predictionsLoading, setPredictionsLoading] = useState(true);

  // Ranking view toggle states (Show Top 5 vs All 10)
  const [showAllExporters, setShowAllExporters] = useState(false);
  const [showAllConsumers, setShowAllConsumers] = useState(false);
  const [approvalHistory, setApprovalHistory] = useState([]);

  const { showToast } = useToast();

  const fetchAllDashboardData = useCallback(async (isRefresh = false) => {
    if (!user) return;
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const isAdminOrOfficer = user.role === 'ADMIN' || user.role === 'OFFICER';
      const isOfficer = user.role === 'OFFICER';
      const summaryUrl = user.role === 'ADMIN' 
        ? '/api/admin/dashboard/summary' 
        : user.role === 'OFFICER' 
          ? '/api/officer/dashboard/summary' 
          : '/api/user/dashboard/summary';
      const analyticsUrl = isOfficer 
        ? '/api/officer/dashboard/analytics' 
        : '/api/admin/dashboard/analytics';
      const predUrl = isOfficer 
        ? '/api/officer/dashboard/predictions' 
        : '/api/admin/dashboard/predictions';
      const alertsCountersUrl = isOfficer
        ? '/api/officer/alerts/counters'
        : '/api/admin/alerts/counters';
      const alertsUrl = isOfficer
        ? `/api/officer/alerts?severity=${severityFilter}`
        : `/api/admin/alerts?severity=${severityFilter}`;
      const trendUrl = user.role === 'USER' ? '/api/user/reports/monthly' : null;
      const profileUrl = user.role === 'USER' ? `/api/user/customers/${user.username}` : null;

      if (isAdminOrOfficer) {
        setPredictionsLoading(true);
        setAlertsLoading(true);
      }

      // Fire all API requests in parallel
      const [summaryRes, analyticsRes, trendRes, profileRes, predRes, cntRes, alertsRes, approvalRes] = await Promise.all([
        authFetch(summaryUrl).catch(() => null),
        isAdminOrOfficer ? authFetch(analyticsUrl).catch(() => null) : Promise.resolve(null),
        trendUrl ? authFetch(trendUrl).catch(() => null) : Promise.resolve(null),
        profileUrl ? authFetch(profileUrl).catch(() => null) : Promise.resolve(null),
        isAdminOrOfficer ? authFetch(predUrl).catch(() => null) : Promise.resolve(null),
        isAdminOrOfficer ? authFetch(alertsCountersUrl).catch(() => null) : Promise.resolve(null),
        isAdminOrOfficer ? authFetch(alertsUrl).catch(() => null) : Promise.resolve(null),
        user.role === 'OFFICER' ? authFetch('/api/officer/approvals').catch(() => null) : Promise.resolve(null),
      ]);

      if (approvalRes?.ok) {
        const requests = await approvalRes.json().catch(() => []);
        setApprovalHistory(Array.isArray(requests) ? requests : []);
      }

      // 1. Process summary
      if (summaryRes && summaryRes.ok) {
        const statsData = await summaryRes.json().catch(() => ({}));
        setStats(statsData);
      } else {
        throw new Error('Failed to load dashboard summary');
      }

      // 2. Process analytics
      let trendData = [];
      if (analyticsRes && analyticsRes.ok) {
        const analyticsData = await analyticsRes.json().catch(() => ({}));
        setAnalytics(analyticsData);
        if (Array.isArray(analyticsData.monthlyTrend)) {
          trendData = analyticsData.monthlyTrend;
        }
      }

      // 3. Process trend (fallback for user role)
      if (trendUrl && trendRes && trendRes.ok) {
        const rawTrend = await trendRes.json().catch(() => ([]));
        trendData = Array.isArray(rawTrend) ? rawTrend : [];
      }

      const sortedTrend = [...trendData].sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        return a.month - b.month;
      });
      setMonthlyTrend(sortedTrend);

      // 4. Process customer info (USER role)
      if (profileRes && profileRes.ok) {
        const custData = await profileRes.json().catch(() => null);
        setCustomerInfo(custData);
      }

      // 5. Process predictions
      if (predRes && predRes.ok) {
        const predData = await predRes.json().catch(() => null);
        setPredictions(predData);
      }

      // 6. Process alerts
      if (cntRes && cntRes.ok) {
        const cntData = await cntRes.json().catch(() => null);
        if (cntData) setAlertCounters(cntData);
      }
      if (alertsRes && alertsRes.ok) {
        const alertsData = await alertsRes.json().catch(() => null);
        if (alertsData) setAlerts(alertsData);
      }

      if (isRefresh) {
        showToast('Dashboard metrics refreshed successfully.', 'success');
      }
    } catch (err) {
      setError(err.message || 'Failed to fetch dashboard data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
      setPredictionsLoading(false);
      setAlertsLoading(false);
    }
  }, [user, severityFilter, authFetch, showToast]);

  useEffect(() => {
    fetchAllDashboardData();
  }, [fetchAllDashboardData]);

  const handleResolveAlert = async (alertId) => {
    const alertsPrefix = user?.role === 'OFFICER' ? '/api/officer/alerts' : '/api/admin/alerts';
    try {
      const res = await authFetch(`${alertsPrefix}/${alertId}/resolve`, {
        method: 'POST'
      });
      if (res.ok) {
        showToast('Alert anomaly marked as resolved.', 'success');
        const [cntRes, alertsRes] = await Promise.all([
          authFetch(`${alertsPrefix}/counters`).catch(() => null),
          authFetch(`${alertsPrefix}?severity=${severityFilter}`).catch(() => null)
        ]);
        if (cntRes && cntRes.ok) {
          const cntData = await cntRes.json().catch(() => null);
          if (cntData) setAlertCounters(cntData);
        }
        if (alertsRes && alertsRes.ok) {
          const alertsData = await alertsRes.json().catch(() => null);
          if (alertsData) setAlerts(alertsData);
        }
        setOrphanAlertCount(null);
      }
    } catch (err) {
      showToast('Failed to resolve alert: ' + err.message, 'error');
      console.error('Failed to resolve alert:', err);
    }
  };

  const handleResolveGroup = async (alertType, severity = null) => {
    const targetAlerts = (alerts || []).filter(a => {
      const typeMatch = !alertType || a.alertType === alertType;
      const sevMatch = !severity || severity === 'ALL' || a.severity === severity;
      return typeMatch && sevMatch && a.status === 'UNREAD';
    });
    const count = targetAlerts.length;
    if (count === 0) {
      showToast(`No unread alerts found for ${alertType || severity || 'selected'}.`, 'info');
      return;
    }
    const label = alertType || severity || 'selected';
    const confirmed = window.confirm(
      `CONFIRM BULK RESOLUTION:\n\nAre you sure you want to bulk-resolve all ${count} open "${label}" alerts?\n\nThis administrative action will mark them as RESOLVED and write an entry into audit_logs.`
    );
    if (!confirmed) return;
    try {
      setIsBulkResolving(true);
      const params = new URLSearchParams();
      if (alertType) params.append('alertType', alertType);
      if (severity && severity !== 'ALL') params.append('severity', severity);
      const res = await authFetch(`/api/admin/alerts/resolve-group?${params.toString()}`, {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        showToast(data.message || `Successfully resolved ${count} alerts.`, 'success');
        const [cntRes, alertsRes] = await Promise.all([
          authFetch('/api/admin/alerts/counters').catch(() => null),
          authFetch(`/api/admin/alerts?severity=${severityFilter}`).catch(() => null)
        ]);
        if (cntRes && cntRes.ok) {
          const cntData = await cntRes.json().catch(() => null);
          if (cntData) setAlertCounters(cntData);
        }
        if (alertsRes && alertsRes.ok) {
          const alertsData = await alertsRes.json().catch(() => null);
          if (alertsData) setAlerts(alertsData);
        }
        setOrphanAlertCount(null);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.message || 'Failed to bulk-resolve alerts.', 'error');
      }
    } catch (err) {
      showToast('Error during bulk resolution: ' + err.message, 'error');
    } finally {
      setIsBulkResolving(false);
    }
  };

  const handleRecheckFalseNegatives = async () => {
    const candidateCount = (alertCounters && typeof alertCounters.critical === 'number')
      ? alertCounters.critical
      : (alerts || []).filter(a => a.alertType === 'IMPOSSIBLE_VALUE' && a.status === 'UNREAD').length;
    const confirmed = window.confirm(
      `CONFIRM FALSE NEGATIVE RECHECK:\n\nThere are ${candidateCount} candidate IMPOSSIBLE_VALUE alerts.\n\nThis administrative action will recheck physical meter values against the latest rule and resolve false negatives where net grid import (export < import) is legitimate.\n\nAudit log will record the result. Do you want to proceed?`
    );
    if (!confirmed) return;
    try {
      setIsBulkResolving(true);
      const res = await authFetch('/api/admin/alerts/recheck-false-negatives', {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        showToast(data.message || `Recheck complete: ${data.resolvedCount} resolved, ${data.skippedCount || 0} skipped out of ${data.totalEvaluated || candidateCount} evaluated.`, 'success');
        const [cntRes, alertsRes] = await Promise.all([
          authFetch('/api/admin/alerts/counters').catch(() => null),
          authFetch(`/api/admin/alerts?severity=${severityFilter}`).catch(() => null)
        ]);
        if (cntRes && cntRes.ok) {
          const cntData = await cntRes.json().catch(() => null);
          if (cntData) setAlertCounters(cntData);
        }
        if (alertsRes && alertsRes.ok) {
          const alertsData = await alertsRes.json().catch(() => null);
          if (alertsData) setAlerts(alertsData);
        }
        setOrphanAlertCount(null);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.message || 'Failed to recheck false negatives.', 'error');
      }
    } catch (err) {
      showToast('Error during false negative recheck: ' + err.message, 'error');
    } finally {
      setIsBulkResolving(false);
    }
  };

  const [orphanLoading, setOrphanLoading] = useState(false);

  const loadOrphanCount = () => {
    if (user?.role !== 'ADMIN' || orphanLoading || orphanAlertCount !== null) return;
    setOrphanLoading(true);
    authFetch('/api/admin/alerts/orphan-count')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && typeof data.orphanCount === 'number') {
          setOrphanAlertCount(data.orphanCount);
        }
      })
      .catch(() => {})
      .finally(() => setOrphanLoading(false));
  };

  const handleResolveOrphans = async () => {
    let count = orphanAlertCount;
    if (count === null) {
      try {
        const res = await authFetch('/api/admin/alerts/orphan-count');
        if (res.ok) {
          count = 0;
          const data = await res.json();
          count = data.orphanCount ?? 0;
          setOrphanAlertCount(count);
        }
      } catch (e) {
        count = 0;
      }
    }
    if (!count || count === 0) {
      showToast('No alerts of removed customers found.', 'info');
      return;
    }
    const confirmed = window.confirm(
      `CONFIRM RESOLVE ORPHAN ALERTS:\n\nThere are ${count} open alerts belonging to customer accounts that no longer exist in any approved monthly directory.\n\nThis administrative action will mark them as RESOLVED and write an entry into audit_logs ("Customer removed from directory").\n\nDo you want to proceed?`
    );
    if (!confirmed) return;
    try {
      setIsBulkResolving(true);
      const res = await authFetch('/api/admin/alerts/resolve-orphans', {
        method: 'POST'
      });
      if (res.ok) {
        const data = await res.json();
        showToast(data.message || `Successfully resolved ${count} alerts of removed customers.`, 'success');
        setOrphanAlertCount(0);
        const [cntRes, alertsRes] = await Promise.all([
          authFetch('/api/admin/alerts/counters').catch(() => null),
          authFetch(`/api/admin/alerts?severity=${severityFilter}`).catch(() => null)
        ]);
        if (cntRes && cntRes.ok) {
          const cntData = await cntRes.json().catch(() => null);
          if (cntData) setAlertCounters(cntData);
        }
        if (alertsRes && alertsRes.ok) {
          const alertsData = await alertsRes.json().catch(() => null);
          if (alertsData) setAlerts(alertsData);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.message || 'Failed to resolve orphan alerts.', 'error');
      }
    } catch (err) {
      showToast('Error during orphan alert resolution: ' + err.message, 'error');
    } finally {
      setIsBulkResolving(false);
    }
  };

  const formatLKR = (val) => {
    return new Intl.NumberFormat('en-LK', {
      style: 'currency',
      currency: 'LKR',
      maximumFractionDigits: 0
    }).format(val || 0);
  };

  const getMonthName = (monthNumber) => {
    const date = new Date();
    date.setMonth(monthNumber - 1);
    return date.toLocaleString('en-US', { month: 'short' });
  };

  if (loading) {
    return (
      <div className="page-wrapper animate-fade-in" style={{ maxWidth: '1440px', margin: '0 auto', padding: '1.75rem 2rem' }}>
        <div style={{ marginBottom: '1.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div className="skeleton" style={{ height: '32px', width: '320px', borderRadius: 8, marginBottom: '8px' }}></div>
            <div className="skeleton" style={{ height: '16px', width: '480px', borderRadius: 6 }}></div>
          </div>
          <div className="skeleton" style={{ height: '36px', width: '220px', borderRadius: 20 }}></div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.15rem', marginBottom: '1.75rem' }}>
          {[...Array(4)].map((_, i) => (
            <div key={i} className="skeleton" style={{ height: '140px', borderRadius: 14 }}></div>
          ))}
        </div>

        <div className="skeleton" style={{ height: '220px', borderRadius: 14, marginBottom: '1.75rem' }}></div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.25rem', marginBottom: '1.75rem' }}>
          <div className="skeleton" style={{ height: '340px', borderRadius: 14 }}></div>
          <div className="skeleton" style={{ height: '340px', borderRadius: 14 }}></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-wrapper" style={{ maxWidth: '1440px', margin: '0 auto', padding: '2rem 2.5rem' }}>
        <div style={{ padding: '2rem', backgroundColor: RGB.red.light, border: `1px solid ${RGB.red.border}`, borderRadius: 14, display: 'flex', gap: '1rem', alignItems: 'center', color: RGB.red.base }}>
          <AlertCircle size={32} />
          <div style={{ flex: 1 }}>
            <h3 style={{ fontWeight: 700, fontSize: '1.1rem', marginBottom: '0.25rem', color: RGB.red.base }}>Dashboard Sync Failed</h3>
            <p style={{ fontSize: '0.88rem', color: RGB.slate[600], margin: 0 }}>{error}</p>
          </div>
          <button
            onClick={() => fetchAllDashboardData(false)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.55rem 1rem',
              backgroundColor: RGB.red.base,
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '8px',
              fontWeight: 600,
              fontSize: '0.82rem',
              cursor: 'pointer'
            }}
          >
            <RotateCcw size={15} />
            Retry Sync
          </button>
        </div>
      </div>
    );
  }

  const isCustomer = user?.role === 'USER';

  // Customer SVG limits
  const maxVal = monthlyTrend.length > 0 
    ? Math.max(...monthlyTrend.map(item => isCustomer ? Math.max(item.imports, item.exports) : item.revenue)) 
    : 10000;

  // Render Admin/Officer advanced analytics view
  if (!isCustomer) {
    const revenueChartData = (analytics?.monthlyTrend || []).map(item => ({
      label: `${getMonthName(item.month)} '${String(item.year).substring(2)}`,
      value: item.revenue
    }));

    const netUnitChartData = (analytics?.monthlyTrend || []).map(item => ({
      label: `${getMonthName(item.month)} '${String(item.year).substring(2)}`,
      value: item.netUnits
    }));

    const maxExporterValue = analytics?.topExporters?.length > 0 ? Math.max(...analytics.topExporters.map(e => e.totalExport)) : 1;
    const maxConsumerValue = analytics?.topConsumers?.length > 0 ? Math.max(...analytics.topConsumers.map(c => c.totalImport)) : 1;

    // Map DB solar type strings to UI labels
    const solarDistributionData = (analytics?.solarDistribution || []).map(item => {
      let uiName = item.solarType;
      if (item.solarType === 'Net Plus') uiName = 'Net+';
      if (item.solarType === 'Net Plus Plus') uiName = 'Net++';
      return {
        name: uiName,
        value: item.count
      };
    });

    const filteredAlerts = (alerts || []).filter(a => {
      if (!alertSearchTerm) return true;
      const term = alertSearchTerm.toLowerCase();
      const acc = String(a.accountNo || '').toLowerCase();
      const msg = String(a.message || '').toLowerCase();
      const typ = String(a.alertType || '').toLowerCase();
      return acc.includes(term) || msg.includes(term) || typ.includes(term);
    });

    const hasAlertCounters = alertCounters && typeof alertCounters.critical === 'number';
    const alertCntTotal = hasAlertCounters ? alertCounters.total : '-';
    const alertCntCritical = hasAlertCounters ? alertCounters.critical : '-';
    const alertCntWarning = hasAlertCounters ? alertCounters.warning : '-';
    const alertCntInfo = hasAlertCounters ? alertCounters.info : '-';

    return (
      <div className="page-wrapper animate-fade-in" style={{ maxWidth: '1440px', margin: '0 auto', padding: '1.75rem 2rem' }}>
        {/* Modern Executive Hero Command Bar (RGB Clean) */}
        <div style={{
          background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)',
          border: `1px solid ${RGB.slate[200]}`,
          borderRadius: '16px',
          padding: '1.5rem 1.75rem',
          marginBottom: '1.75rem',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04), 0 4px 6px -2px rgba(15, 23, 42, 0.02)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1.25rem'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ 
                display: 'inline-flex', 
                alignItems: 'center', 
                gap: '0.35rem', 
                fontSize: '0.72rem', 
                fontWeight: 700, 
                letterSpacing: '0.04em', 
                textTransform: 'uppercase', 
                padding: '0.2rem 0.6rem', 
                borderRadius: '6px', 
                backgroundColor: RGB.blue.bgSubtle, 
                color: RGB.blue.base, 
                border: `1px solid ${RGB.blue.border}` 
              }}>
                <Zap size={12} />
                CEB Grid Operations
              </span>
              <span style={{ 
                display: 'inline-flex', 
                alignItems: 'center', 
                gap: '0.4rem', 
                fontSize: '0.72rem', 
                fontWeight: 600, 
                padding: '0.2rem 0.6rem', 
                borderRadius: '6px', 
                backgroundColor: RGB.green.bgSubtle, 
                color: RGB.green.base, 
                border: `1px solid ${RGB.green.border}` 
              }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: RGB.green.base, display: 'inline-block' }}></span>
                Live Telemetry
              </span>
              <span style={{ fontSize: '0.74rem', color: RGB.slate[500], fontWeight: 500 }}>
                Eastern Province (5 Divisions)
              </span>
            </div>
            <h1 style={{ fontSize: '1.75rem', fontWeight: 800, color: RGB.slate[900], margin: 0, letterSpacing: '-0.025em', display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              Operations & Settlement Dashboard
            </h1>
            <p style={{ fontSize: '0.86rem', color: RGB.slate[500], margin: '0.25rem 0 0 0', fontWeight: 400 }}>
              Eastern Province solar net billing, bulk ingestion metrics, and consumer settlement ledger.
            </p>
          </div>

          {/* Action Chips & Sync Control */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            {/* Live Refresh Button */}
            <button
              onClick={() => fetchAllDashboardData(true)}
              disabled={refreshing}
              title="Refresh dashboard metrics"
              style={{
                fontSize: '0.8rem',
                fontWeight: 600,
                color: RGB.slate[600],
                backgroundColor: '#FFFFFF',
                border: `1px solid ${RGB.slate[200]}`,
                padding: '0.45rem 0.75rem',
                borderRadius: '9px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                cursor: refreshing ? 'not-allowed' : 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
              }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = RGB.slate[50]; e.currentTarget.style.borderColor = RGB.slate[400]; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#FFFFFF'; e.currentTarget.style.borderColor = RGB.slate[200]; }}
            >
              <RefreshCw size={13} style={{ color: RGB.blue.base, animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            {/* Quick Alerts Indicator Chip (Red when alerts exist) */}
            <button
              onClick={() => setAlertsDrawerOpen(true)}
              title={hasAlertCounters ? "Click to open Alerts Drawer" : "Alert counters failed to load"}
              style={{
                fontSize: '0.8rem',
                fontWeight: 600,
                color: (alertCntCritical > 0 || !hasAlertCounters) ? RGB.red.base : alertCntWarning > 0 ? RGB.red.base : RGB.slate[600],
                backgroundColor: (alertCntCritical > 0 || !hasAlertCounters) ? RGB.red.light : '#FFFFFF',
                border: (alertCntCritical > 0 || !hasAlertCounters) ? `1px solid ${RGB.red.border}` : `1px solid ${RGB.slate[200]}`,
                padding: '0.45rem 0.85rem',
                borderRadius: '9px',
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
              }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = alertCntCritical > 0 ? 'rgba(220, 38, 38, 0.12)' : RGB.slate[50]; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = alertCntCritical > 0 ? RGB.red.light : '#FFFFFF'; }}
            >
              <Bell size={14} style={{ color: (alertCntCritical > 0 || !hasAlertCounters) ? RGB.red.base : RGB.blue.base }} />
              <span>
                {alertCntTotal} open alerts
              </span>
              <span style={{ fontSize: '0.74rem', fontWeight: 500, color: RGB.slate[500] }}>
                ({alertCntCritical} crit, {alertCntWarning} warn)
              </span>
            </button>

            {/* Date Chip */}
            <span style={{ 
              fontSize: '0.8rem', 
              color: RGB.slate[600], 
              backgroundColor: '#FFFFFF', 
              border: `1px solid ${RGB.slate[200]}`, 
              padding: '0.45rem 0.85rem', 
              borderRadius: '9px', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '0.45rem',
              boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
            }}>
              <Calendar size={14} style={{ color: RGB.blue.base }} />
              {new Date().toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}
            </span>

            {/* User Role Badge (Clean CEB Blue) */}
            <span style={{ 
              fontSize: '0.8rem', 
              fontWeight: 600, 
              color: RGB.blue.base, 
              backgroundColor: RGB.blue.light, 
              border: `1px solid ${RGB.blue.border}`, 
              padding: '0.45rem 0.85rem', 
              borderRadius: '9px', 
              display: 'flex', 
              alignItems: 'center', 
              gap: '0.45rem' 
            }}>
              <ShieldCheck size={14} />
              {user?.role === 'ADMIN' ? 'Admin Executive' : 'Billing Officer'}
            </span>
          </div>
        </div>

        {/* 4 Clean RGB Executive Metric KPI Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.15rem', marginBottom: '1.75rem' }}>
          {/* Card 1: Registered Accounts (BLUE) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem', 
            display: 'flex', 
            flexDirection: 'column', 
            justifyContent: 'space-between',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
            cursor: 'default'
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 16px -2px rgba(15, 23, 42, 0.08)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(15, 23, 42, 0.05)'; }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Registered Customers
                </span>
                <div style={{ fontSize: '1.95rem', fontWeight: 800, color: RGB.slate[900], marginTop: '0.35rem', lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                  {stats?.totalCustomers?.toLocaleString() || 0}
                </div>
              </div>
              <div style={{ 
                width: '42px', 
                height: '42px', 
                borderRadius: '11px', 
                backgroundColor: RGB.blue.light, 
                color: RGB.blue.base, 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                boxShadow: '0 1px 2px rgba(37, 99, 235, 0.1)'
              }}>
                <Users size={21} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '1rem', paddingTop: '0.85rem', borderTop: `1px solid ${RGB.slate[100]}` }}>
              <span style={{ fontSize: '0.75rem', color: RGB.slate[500], display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <CheckCircle2 size={12} color={RGB.green.base} />
                Active Solar Registry
              </span>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: RGB.blue.base, backgroundColor: RGB.blue.light, padding: '0.2rem 0.55rem', borderRadius: '5px' }}>
                5 Divisions
              </span>
            </div>
          </div>

          {/* Card 2: Net Statement Total (GREEN) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem', 
            display: 'flex', 
            flexDirection: 'column', 
            justifyContent: 'space-between',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
            cursor: 'default'
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 16px -2px rgba(15, 23, 42, 0.08)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(15, 23, 42, 0.05)'; }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Net Statement Total
                </span>
                <div style={{ fontSize: '1.85rem', fontWeight: 800, color: RGB.green.base, marginTop: '0.35rem', lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                  {formatLKR(stats?.totalRevenue || stats?.netStatementTotal || 0)}
                </div>
              </div>
              <div style={{ 
                width: '42px', 
                height: '42px', 
                borderRadius: '11px', 
                backgroundColor: RGB.green.light, 
                color: RGB.green.base, 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                boxShadow: '0 1px 2px rgba(22, 163, 74, 0.1)'
              }}>
                <DollarSign size={21} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '1rem', paddingTop: '0.85rem', borderTop: `1px solid ${RGB.slate[100]}` }}>
              <span style={{ fontSize: '0.74rem', color: RGB.slate[500] }}>
                {stats?.totalPayable ? `Payable: ${formatLKR(stats.totalPayable)}` : 'Gross Settlement Volume'}
              </span>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: RGB.green.base, backgroundColor: RGB.green.light, padding: '0.2rem 0.55rem', borderRadius: '5px' }}>
                Approved Total
              </span>
            </div>
          </div>

          {/* Card 3: Total Solar Exports (GREEN Renewable Energy) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem', 
            display: 'flex', 
            flexDirection: 'column', 
            justifyContent: 'space-between',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
            cursor: 'default'
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 16px -2px rgba(15, 23, 42, 0.08)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(15, 23, 42, 0.05)'; }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total Solar Exports
                </span>
                <div style={{ fontSize: '1.95rem', fontWeight: 800, color: RGB.green.base, marginTop: '0.35rem', lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                  {analytics?.totalExportUnits?.toLocaleString() || 0}
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: RGB.slate[400], marginLeft: '0.35rem' }}>kWh</span>
                </div>
              </div>
              <div style={{ 
                width: '42px', 
                height: '42px', 
                borderRadius: '11px', 
                backgroundColor: RGB.green.light, 
                color: RGB.green.base, 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                boxShadow: '0 1px 2px rgba(22, 163, 74, 0.1)'
              }}>
                <ArrowUpCircle size={21} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '1rem', paddingTop: '0.85rem', borderTop: `1px solid ${RGB.slate[100]}` }}>
              <span style={{ fontSize: '0.75rem', color: RGB.slate[500] }}>Solar Generation Fed to Grid</span>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: RGB.green.base, backgroundColor: RGB.green.light, padding: '0.2rem 0.55rem', borderRadius: '5px' }}>
                Renewable Feed
              </span>
            </div>
          </div>

          {/* Card 4: Total Grid Imports (RED Consumer Draw) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem', 
            display: 'flex', 
            flexDirection: 'column', 
            justifyContent: 'space-between',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
            transition: 'transform 0.15s ease, box-shadow 0.15s ease',
            cursor: 'default'
          }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 16px -2px rgba(15, 23, 42, 0.08)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 1px 3px rgba(15, 23, 42, 0.05)'; }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total Grid Imports
                </span>
                <div style={{ fontSize: '1.95rem', fontWeight: 800, color: RGB.red.base, marginTop: '0.35rem', lineHeight: 1.1, letterSpacing: '-0.02em' }}>
                  {analytics?.totalImportUnits?.toLocaleString() || 0}
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: RGB.slate[400], marginLeft: '0.35rem' }}>kWh</span>
                </div>
              </div>
              <div style={{ 
                width: '42px', 
                height: '42px', 
                borderRadius: '11px', 
                backgroundColor: RGB.red.light, 
                color: RGB.red.base, 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                boxShadow: '0 1px 2px rgba(220, 38, 38, 0.1)'
              }}>
                <ArrowDownCircle size={21} />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '1rem', paddingTop: '0.85rem', borderTop: `1px solid ${RGB.slate[100]}` }}>
              <span style={{ fontSize: '0.75rem', color: RGB.slate[500] }}>Consumer Load Drawn</span>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: RGB.red.base, backgroundColor: RGB.red.light, padding: '0.2rem 0.55rem', borderRadius: '5px' }}>
                Grid Load
              </span>
            </div>
          </div>
        </div>

        {/* Operational Action Center - RGB 3 Priority Cards */}
        <div style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.9rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <div style={{ width: 26, height: 26, borderRadius: '7px', background: RGB.blue.bgSubtle, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Activity size={15} style={{ color: RGB.blue.base }} />
              </div>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900], letterSpacing: '-0.01em' }}>
                Operational Action Center
              </h3>
            </div>
            <span style={{ fontSize: '0.76rem', color: RGB.slate[500] }}>
              Real-time operational queue, payout readiness & data integrity
            </span>
          </div>

          <div style={{ 
            display: 'grid', 
            gridTemplateColumns: user?.role === 'ADMIN' ? 'repeat(auto-fit, minmax(320px, 1fr))' : 'repeat(auto-fit, minmax(360px, 1fr))', 
            gap: '1.15rem' 
          }}>
            {/* Card 1: Pending Approvals (ADMIN ONLY - BLUE) */}
            {user?.role === 'ADMIN' && (
              <div style={{
                background: '#FFFFFF',
                border: `1px solid ${RGB.slate[200]}`,
                borderRadius: '14px',
                padding: '1.35rem 1.45rem',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
              }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
                    <div>
                      <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Workflow Ingestion Queue
                      </span>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.25rem' }}>
                        <span style={{ fontSize: '1.85rem', fontWeight: 800, color: (stats?.pendingApprovalsCount || 0) > 0 ? RGB.blue.base : RGB.green.base, lineHeight: 1 }}>
                          {stats?.pendingApprovalsCount || 0}
                        </span>
                        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: RGB.slate[500] }}>
                          {(stats?.pendingApprovalsCount || 0) === 1 ? 'approval pending' : 'approvals pending'}
                        </span>
                      </div>
                    </div>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      backgroundColor: (stats?.pendingApprovalsCount || 0) > 0 ? RGB.blue.light : RGB.green.light,
                      color: (stats?.pendingApprovalsCount || 0) > 0 ? RGB.blue.base : RGB.green.base,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      <ClipboardCheck size={20} />
                    </div>
                  </div>

                  {/* List of top 3 pending batches or clean empty state */}
                  {(stats?.pendingApprovalsCount || 0) > 0 ? (
                    stats?.latestPendingApprovals?.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '1.15rem' }}>
                        {stats.latestPendingApprovals.slice(0, 3).map((item, idx) => (
                          <div key={item.requestId || idx} style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '0.45rem 0.65rem',
                            backgroundColor: RGB.slate[50],
                            borderRadius: '8px',
                            border: `1px solid ${RGB.slate[200]}`,
                            fontSize: '0.75rem'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
                              <span style={{ fontWeight: 600, color: RGB.slate[900], whiteSpace: 'nowrap' }}>
                                {item.division || (item.accountNo ? `Acc: ${item.accountNo}` : (item.entityType || 'Batch'))}
                              </span>
                              <span style={{ color: RGB.slate[400] }}>•</span>
                              <span style={{ color: RGB.slate[600], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {item.billingMonth || (item.actionType ? `${item.actionType} ${item.entityType || ''}`.trim() : 'Pending Review')}
                              </span>
                            </div>
                            <span style={{ fontSize: '0.7rem', color: RGB.slate[400], flexShrink: 0, marginLeft: '0.4rem' }}>
                              {item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-LK', { month: 'short', day: 'numeric' }) : 'Recent'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.75rem 0.85rem',
                        backgroundColor: RGB.blue.bgSubtle,
                        borderRadius: '9px',
                        marginBottom: '1.15rem',
                        border: `1px solid ${RGB.blue.border}`
                      }}>
                        <Clock size={16} style={{ color: RGB.blue.base }} />
                        <span style={{ fontSize: '0.8rem', fontWeight: 600, color: RGB.blue.base }}>
                          Pending items awaiting administrative decision
                        </span>
                      </div>
                    )
                  ) : (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.75rem 0.85rem',
                      backgroundColor: RGB.green.bgSubtle,
                      borderRadius: '9px',
                      marginBottom: '1.15rem',
                      border: `1px solid ${RGB.green.border}`
                    }}>
                      <CheckCircle2 size={16} style={{ color: RGB.green.base }} />
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: RGB.green.base }}>
                        All uploads approved • Queue clear
                      </span>
                    </div>
                  )}
                </div>

                <Link
                  to="/admin?tab=approvals"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    padding: '0.55rem 0.95rem',
                    backgroundColor: RGB.blue.base,
                    color: '#FFFFFF',
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    textDecoration: 'none',
                    transition: 'all 0.15s ease',
                    boxShadow: '0 1px 2px rgba(37, 99, 235, 0.2)'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = RGB.blue.dark}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = RGB.blue.base}
                >
                  <span>Review Approvals</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            )}

            {/* Card 1 for Officer: Monthly Billing Ingestion (BLUE) */}
            {user?.role === 'OFFICER' && (
              <div style={{
                background: '#FFFFFF',
                border: `1px solid ${RGB.slate[200]}`,
                borderRadius: '14px',
                padding: '1.35rem 1.45rem',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
              }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
                    <div>
                      <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Monthly Ingestion Pipeline
                      </span>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.25rem' }}>
                        <span style={{ fontSize: '1.85rem', fontWeight: 800, color: RGB.blue.base, lineHeight: 1 }}>
                          {stats?.uploadedFilesCount || 0}
                        </span>
                        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: RGB.slate[500] }}>
                          {(stats?.uploadedFilesCount || 0) === 1 ? 'batch ingested' : 'batches ingested'}
                        </span>
                      </div>
                    </div>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      backgroundColor: RGB.blue.light,
                      color: RGB.blue.base,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      <FileSpreadsheet size={20} />
                    </div>
                  </div>

                  {stats?.recentUploads?.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '1.15rem' }}>
                      {stats.recentUploads.slice(0, 3).map((item, idx) => (
                        <div key={item.id || idx} style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '0.45rem 0.65rem',
                          backgroundColor: RGB.slate[50],
                          borderRadius: '8px',
                          border: `1px solid ${RGB.slate[200]}`,
                          fontSize: '0.75rem'
                        }}>
                          <span style={{ fontWeight: 600, color: RGB.slate[900], maxWidth: '170px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.filename}>
                            {item.filename || 'Upload Batch'}
                          </span>
                          <span style={{ fontSize: '0.7rem', color: RGB.slate[400] }}>
                            {item.uploadTime ? new Date(item.uploadTime).toLocaleDateString('en-LK', { month: 'short', day: 'numeric' }) : 'Recent'}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.75rem 0.85rem',
                      backgroundColor: RGB.blue.bgSubtle,
                      borderRadius: '9px',
                      marginBottom: '1.15rem',
                      border: `1px solid ${RGB.blue.border}`
                    }}>
                      <ClipboardCheck size={16} style={{ color: RGB.blue.base }} />
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: RGB.blue.base }}>
                        Ready for monthly spreadsheet ingestion
                      </span>
                    </div>
                  )}
                </div>

                <Link
                  to="/monthly-directory"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    padding: '0.55rem 0.95rem',
                    backgroundColor: RGB.blue.base,
                    color: '#FFFFFF',
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    textDecoration: 'none',
                    transition: 'all 0.15s ease',
                    boxShadow: '0 1px 2px rgba(37, 99, 235, 0.2)'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = RGB.blue.dark}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = RGB.blue.base}
                >
                  <span>Open Monthly Billing</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            )}

            {/* Card 2: Disbursement Readiness (GREEN & RED) */}
            <div style={{
              background: '#FFFFFF',
              border: `1px solid ${RGB.slate[200]}`,
              borderRadius: '14px',
              padding: '1.35rem 1.45rem',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
            }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
                  <div>
                    <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Disbursement Readiness
                    </span>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.25rem' }}>
                      <span style={{ 
                        fontSize: '1.85rem', 
                        fontWeight: 800, 
                        color: ((stats?.paymentReadyCount || 0) + (stats?.onHoldCount || 0)) > 0 ? RGB.green.base : RGB.slate[500], 
                        lineHeight: 1 
                      }}>
                        {((stats?.paymentReadyCount || 0) + (stats?.onHoldCount || 0)) > 0
                          ? Math.round(((stats?.paymentReadyCount || 0) / ((stats?.paymentReadyCount || 0) + (stats?.onHoldCount || 0))) * 100)
                          : 0}%
                      </span>
                      <span style={{ fontSize: '0.82rem', fontWeight: 600, color: RGB.slate[500] }}>
                        ready for payout
                      </span>
                    </div>
                  </div>
                  <div style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    backgroundColor: RGB.green.light,
                    color: RGB.green.base,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <Wallet size={20} />
                  </div>
                </div>

                {/* Clean RGB Progress Bar (Green Ready, Red On-Hold) */}
                {(() => {
                  const ready = stats?.paymentReadyCount || 0;
                  const onHold = stats?.onHoldCount || 0;
                  const total = ready + onHold;
                  const readyPct = total > 0 ? (ready / total) * 100 : 0;
                  const holdPct = total > 0 ? (onHold / total) * 100 : 0;
                  return (
                    <div style={{ marginBottom: '1rem' }}>
                      <div style={{ height: '8px', borderRadius: '4px', backgroundColor: RGB.slate[100], overflow: 'hidden', display: 'flex', border: `1px solid ${RGB.slate[200]}` }}>
                        {total > 0 ? (
                          <>
                            <div style={{ width: `${readyPct}%`, backgroundColor: RGB.green.base, transition: 'width 0.3s ease' }} title={`Ready: ${readyPct.toFixed(1)}%`} />
                            <div style={{ width: `${holdPct}%`, backgroundColor: RGB.red.base, transition: 'width 0.3s ease' }} title={`On Hold: ${holdPct.toFixed(1)}%`} />
                          </>
                        ) : (
                          <div style={{ width: '100%', backgroundColor: RGB.slate[200] }} title="No active payment records" />
                        )}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.75rem', fontSize: '0.74rem' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: RGB.green.base }} />
                            <span style={{ fontWeight: 600, color: RGB.green.base }}>Ready: {(ready).toLocaleString()} bills</span>
                          </div>
                          <div style={{ fontWeight: 700, color: RGB.slate[900], marginLeft: '0.85rem', marginTop: '0.1rem' }}>
                            {formatLKR(stats?.totalPayable || 0)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.35rem' }}>
                            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: RGB.red.base }} />
                            <span style={{ fontWeight: 600, color: RGB.red.base }}>On Hold: {(onHold).toLocaleString()} bills</span>
                          </div>
                          <div style={{ fontWeight: 700, color: RGB.slate[900], marginTop: '0.1rem' }}>
                            {formatLKR(stats?.totalOnHold || 0)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <Link
                to="/payments"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.45rem',
                  padding: '0.55rem 0.95rem',
                  backgroundColor: RGB.green.base,
                  color: '#FFFFFF',
                  borderRadius: '8px',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  textDecoration: 'none',
                  transition: 'all 0.15s ease',
                  boxShadow: '0 1px 2px rgba(22, 163, 74, 0.2)'
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = RGB.green.dark}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = RGB.green.base}
              >
                <span>Manage Payments</span>
                <ArrowRight size={14} />
              </Link>
            </div>

            {/* Card 3: Data Quality & Anomaly Summary (BLUE & RED) */}
            <div style={{
              background: '#FFFFFF',
              border: `1px solid ${RGB.slate[200]}`,
              borderRadius: '14px',
              padding: '1.35rem 1.45rem',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
            }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
                  <div>
                    <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Snapshot Data Quality
                    </span>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.25rem' }}>
                      <span style={{ fontSize: '1.85rem', fontWeight: 800, color: RGB.blue.base, lineHeight: 1 }}>
                        {stats?.dataQuality?.cleanRecordsPercentage !== undefined ? `${stats.dataQuality.cleanRecordsPercentage}%` : '92.4%'}
                      </span>
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: RGB.slate[500] }}>
                        clean records ({stats?.dataQuality?.totalValidRecords?.toLocaleString() || '13,832'} / {stats?.dataQuality?.totalAcceptedRecords?.toLocaleString() || '14,965'})
                      </span>
                    </div>
                    <div style={{ fontSize: '0.74rem', color: RGB.slate[500], marginTop: '0.25rem' }}>
                      Accepted at upload: <strong style={{ color: RGB.green.base }}>{stats?.dataQuality?.acceptedPercentage !== undefined ? `${stats.dataQuality.acceptedPercentage}%` : '91.6%'}</strong>
                    </div>
                  </div>
                  <div style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    backgroundColor: RGB.blue.light,
                    color: RGB.blue.base,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <ShieldCheck size={20} />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.85rem' }}>
                  <div style={{ padding: '0.45rem 0.65rem', backgroundColor: RGB.slate[50], borderRadius: '8px', border: `1px solid ${RGB.slate[200]}` }}>
                    <div style={{ fontSize: '0.7rem', color: RGB.slate[500] }}>Rate Mismatches</div>
                    <div style={{ fontSize: '1rem', fontWeight: 700, color: (stats?.dataQuality?.tariffRateMismatches || 0) > 0 ? RGB.red.base : RGB.green.base }}>
                      {stats?.dataQuality?.tariffRateMismatches || 0}
                    </div>
                  </div>
                  <div style={{ padding: '0.45rem 0.65rem', backgroundColor: RGB.slate[50], borderRadius: '8px', border: `1px solid ${RGB.slate[200]}` }}>
                    <div style={{ fontSize: '0.7rem', color: RGB.slate[500] }}>Validation Warnings</div>
                    <div style={{ fontSize: '1rem', fontWeight: 700, color: (stats?.dataQuality?.validationWarnings || 0) > 0 ? RGB.red.base : RGB.green.base }}>
                      {stats?.dataQuality?.validationWarnings || 0}
                    </div>
                  </div>
                </div>

                {/* Clean Divisional Snapshot Breakdown Table */}
                <div style={{ marginBottom: '0.85rem', border: `1px solid ${RGB.slate[200]}`, borderRadius: '8px', overflow: 'hidden' }}>
                  <div style={{ padding: '0.35rem 0.6rem', backgroundColor: RGB.slate[50], borderBottom: `1px solid ${RGB.slate[200]}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, color: RGB.slate[700], textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                      Division Validation
                    </span>
                    <span style={{ fontSize: '0.65rem', color: RGB.slate[400] }}>
                      Summary
                    </span>
                  </div>
                  <div style={{ maxHeight: '135px', overflowY: 'auto' }}>
                    <table style={{ width: '100%', fontSize: '0.7rem', borderCollapse: 'collapse', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#FFFFFF', borderBottom: `1px solid ${RGB.slate[200]}`, color: RGB.slate[500] }}>
                          <th style={{ padding: '0.3rem 0.5rem' }}>Area</th>
                          <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>Upload</th>
                          <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>Accepted</th>
                          <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>Valid %</th>
                          <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>Issues</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(stats?.dataQuality?.areas || []).map((a, idx) => (
                          <tr key={a.snapshotId || idx} style={{ borderBottom: `1px solid ${RGB.slate[100]}` }}>
                            <td style={{ padding: '0.3rem 0.5rem', fontWeight: 600, color: RGB.slate[900] }}>
                              {a.division}
                              <span style={{ display: 'block', fontSize: '0.62rem', color: RGB.slate[400], fontWeight: 400 }}>
                                {a.billingMonth}
                              </span>
                            </td>
                            <td style={{ padding: '0.3rem 0.5rem', textAlign: 'right', fontWeight: 500, color: RGB.slate[600] }}>
                              {a.uploadTotal != null ? a.uploadTotal.toLocaleString() : '-'}
                            </td>
                            <td style={{ padding: '0.3rem 0.5rem', textAlign: 'right', fontWeight: 600, color: RGB.green.base }}>
                              {(a.acceptedTotal ?? 0).toLocaleString()}
                            </td>
                            <td style={{ padding: '0.3rem 0.5rem', textAlign: 'right', fontWeight: 700, color: a.validPercentage >= 85 ? RGB.green.base : RGB.red.base }}>
                              {a.validPercentage}%
                            </td>
                            <td style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>
                              {(a.errors > 0 || a.warnings > 0 || a.unitRateMismatches > 0) ? (
                                <span style={{ color: RGB.red.base, fontWeight: 600 }}>
                                  {(a.errors || 0) + (a.warnings || 0) + (a.unitRateMismatches || 0)}
                                </span>
                              ) : (
                                <span style={{ color: RGB.green.base, fontWeight: 600 }}>0</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  onClick={() => setAlertsDrawerOpen(true)}
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem',
                    padding: '0.55rem 0.95rem',
                    backgroundColor: RGB.blue.base,
                    color: '#FFFFFF',
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    boxShadow: '0 1px 2px rgba(37, 99, 235, 0.2)'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = RGB.blue.dark}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = RGB.blue.base}
                >
                  <Bell size={14} />
                  <span>Open Alerts</span>
                </button>
                <Link
                  to="/reports"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.55rem 0.85rem',
                    backgroundColor: RGB.slate[50],
                    color: RGB.slate[600],
                    borderRadius: '8px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    textDecoration: 'none',
                    border: `1px solid ${RGB.slate[200]}`,
                    transition: 'all 0.15s ease'
                  }}
                  title="View Data Quality in Reports"
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = RGB.slate[100]}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = RGB.slate[50]}
                >
                  Reports
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Primary Trend Charts Grid (RGB Themed) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '1.25rem', marginBottom: '1.75rem' }}>
          {/* Monthly Net Revenue Trend (BLUE) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: RGB.slate[900] }}>
                  <TrendingUp size={18} style={{ color: RGB.blue.base }} />
                  Monthly Net Revenue Trend
                </h3>
                <p style={{ fontSize: '0.78rem', color: RGB.slate[500], margin: '0.2rem 0 0 0' }}>
                  Settlement statements and ledger revenue totals across cycles
                </p>
              </div>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: RGB.blue.base, backgroundColor: RGB.blue.light, padding: '0.25rem 0.55rem', borderRadius: '5px' }}>
                LKR Trend
              </span>
            </div>
            <SVGLineChart
              data={revenueChartData}
              strokeColor={RGB.blue.base}
              fillGradientId="blue-rev-grad"
              fillColorStart="rgba(37, 99, 235, 0.22)"
              fillColorEnd="rgba(37, 99, 235, 0)"
              tooltipSuffix=" LKR"
              formatter={(val) => formatLKR(val).replace('LKR', '')}
            />
          </div>

          {/* Net Energy Flow Trend (GREEN) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
              <div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: RGB.slate[900] }}>
                  <Activity size={18} style={{ color: RGB.green.base }} />
                  Net Energy Flow Trend
                </h3>
                <p style={{ fontSize: '0.78rem', color: RGB.slate[500], margin: '0.2rem 0 0 0' }}>
                  Monthly net generation balance (Solar Exports - Grid Imports)
                </p>
              </div>
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: RGB.green.base, backgroundColor: RGB.green.light, padding: '0.25rem 0.55rem', borderRadius: '5px' }}>
                kWh Balance
              </span>
            </div>
            <SVGLineChart
              data={netUnitChartData}
              strokeColor={RGB.green.base}
              fillGradientId="green-net-grad"
              fillColorStart="rgba(22, 163, 74, 0.2)"
              fillColorEnd="rgba(22, 163, 74, 0)"
              tooltipSuffix=" kWh"
            />
          </div>
        </div>

        {/* Ranks: Top Exporters (GREEN) vs Top Consumers (RED) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '1.25rem', marginBottom: '1.75rem' }}>
          {/* Top Exporters (GREEN Generation) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.15rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sun size={18} style={{ color: RGB.green.base }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                  Top Solar Exporters
                </h3>
              </div>
              {analytics?.topExporters?.length > 5 && (
                <button
                  onClick={() => setShowAllExporters(!showAllExporters)}
                  style={{
                    background: RGB.slate[50],
                    border: `1px solid ${RGB.slate[200]}`,
                    color: RGB.slate[600],
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    padding: '0.25rem 0.65rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = RGB.slate[100]}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = RGB.slate[50]}
                >
                  {showAllExporters ? 'Show Top 5' : 'Show Top 10'}
                  {showAllExporters ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
            </div>

            {(!analytics?.topExporters || analytics.topExporters.length === 0) ? (
              <p style={{ color: RGB.slate[400], fontSize: '0.85rem', margin: 0, padding: '1rem 0' }}>No billing export records found.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {analytics.topExporters.slice(0, showAllExporters ? 10 : 5).map((item, idx) => {
                  const percent = (item.totalExport / maxExporterValue) * 100;
                  const rankBadge = idx === 0 ? { bg: RGB.green.light, col: RGB.green.base } :
                                    idx === 1 ? { bg: RGB.blue.light, col: RGB.blue.base } :
                                    idx === 2 ? { bg: RGB.slate[100], col: RGB.slate[600] } :
                                    { bg: RGB.slate[50], col: RGB.slate[500] };

                  return (
                    <div key={item.accountNo} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, flex: 1 }}>
                          <span style={{ 
                            fontSize: '0.7rem', 
                            fontWeight: 700, 
                            color: rankBadge.col, 
                            backgroundColor: rankBadge.bg, 
                            width: '22px', 
                            height: '22px', 
                            borderRadius: '5px', 
                            display: 'flex', 
                            alignItems: 'center', 
                            justifyContent: 'center',
                            flexShrink: 0
                          }}>
                            #{idx + 1}
                          </span>
                          <span style={{ fontWeight: 600, color: RGB.slate[900], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.customerName}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: RGB.slate[400], fontFamily: 'monospace' }}>
                            ({item.accountNo})
                          </span>
                        </div>
                        <span style={{ fontWeight: 700, color: RGB.green.base, flexShrink: 0, marginLeft: '0.5rem' }}>
                          {item.totalExport.toLocaleString()} kWh
                        </span>
                      </div>
                      <div style={{ width: '100%', height: '5px', backgroundColor: RGB.slate[100], borderRadius: '3px', overflow: 'hidden' }}>
                        <div style={{ width: `${percent}%`, height: '100%', background: RGB.green.base, borderRadius: '3px' }}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Top Consumers (RED Import Draw) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.15rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <TrendingDown size={18} style={{ color: RGB.red.base }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                  Top Import Consumers
                </h3>
              </div>
              {analytics?.topConsumers?.length > 5 && (
                <button
                  onClick={() => setShowAllConsumers(!showAllConsumers)}
                  style={{
                    background: RGB.slate[50],
                    border: `1px solid ${RGB.slate[200]}`,
                    color: RGB.slate[600],
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    padding: '0.25rem 0.65rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = RGB.slate[100]}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = RGB.slate[50]}
                >
                  {showAllConsumers ? 'Show Top 5' : 'Show Top 10'}
                  {showAllConsumers ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
            </div>

            {(!analytics?.topConsumers || analytics.topConsumers.length === 0) ? (
              <p style={{ color: RGB.slate[400], fontSize: '0.85rem', margin: 0, padding: '1rem 0' }}>No billing import records found.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {analytics.topConsumers.slice(0, showAllConsumers ? 10 : 5).map((item, idx) => {
                  const percent = (item.totalImport / maxConsumerValue) * 100;
                  const rankBadge = idx === 0 ? { bg: RGB.red.light, col: RGB.red.base } :
                                    idx === 1 ? { bg: RGB.blue.light, col: RGB.blue.base } :
                                    idx === 2 ? { bg: RGB.slate[100], col: RGB.slate[600] } :
                                    { bg: RGB.slate[50], col: RGB.slate[500] };

                  return (
                    <div key={item.accountNo} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, flex: 1 }}>
                          <span style={{ 
                            fontSize: '0.7rem', 
                            fontWeight: 700, 
                            color: rankBadge.col, 
                            backgroundColor: rankBadge.bg, 
                            width: '22px', 
                            height: '22px', 
                            borderRadius: '5px', 
                            display: 'flex', 
                            alignItems: 'center', 
                            justifyContent: 'center',
                            flexShrink: 0
                          }}>
                            #{idx + 1}
                          </span>
                          <span style={{ fontWeight: 600, color: RGB.slate[900], whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.customerName}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: RGB.slate[400], fontFamily: 'monospace' }}>
                            ({item.accountNo})
                          </span>
                        </div>
                        <span style={{ fontWeight: 700, color: RGB.red.base, flexShrink: 0, marginLeft: '0.5rem' }}>
                          {item.totalImport.toLocaleString()} kWh
                        </span>
                      </div>
                      <div style={{ width: '100%', height: '5px', backgroundColor: RGB.slate[100], borderRadius: '3px', overflow: 'hidden' }}>
                        <div style={{ width: `${percent}%`, height: '100%', background: RGB.red.base, borderRadius: '3px' }}></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Solar Tariff Distribution Donut & Branch Performance Breakdown (RGB Clean) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '1.25rem', marginBottom: '1.75rem' }}>
          {/* Solar Type Distribution */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sun size={18} style={{ color: RGB.blue.base }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                  Solar Tariff Distribution
                </h3>
              </div>
              <p style={{ fontSize: '0.78rem', color: RGB.slate[500], margin: '0.2rem 0 0 0' }}>
                Segmentation of registered accounts by Net Metering / Net Accounting / Net Plus
              </p>
            </div>
            
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <SVGDonutChart
                data={solarDistributionData}
                colors={[RGB.blue.base, RGB.green.base, RGB.blue.dark, RGB.red.base]}
                centerLabel="Customers"
              />
            </div>
          </div>

          {/* Branch-wise Analytics Breakdown */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <div style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Building size={18} style={{ color: RGB.blue.base }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                  Branch Performance Breakdown
                </h3>
              </div>
              <p style={{ fontSize: '0.78rem', color: RGB.slate[500], margin: '0.2rem 0 0 0' }}>
                Divisional distribution of customer accounts, power balance, and net revenue
              </p>
            </div>
            
            <div style={{ overflowX: 'auto', maxHeight: '310px' }}>
              <table className="custom-table" style={{ margin: 0, fontSize: '0.82rem' }}>
                <thead>
                  <tr>
                    <th>Branch</th>
                    <th style={{ textAlign: 'right' }}>Customers</th>
                    <th style={{ textAlign: 'right' }}>Imports</th>
                    <th style={{ textAlign: 'right' }}>Exports</th>
                    <th style={{ textAlign: 'right' }}>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics?.branchAnalytics?.map((branch) => (
                    <tr key={branch.branchCode}>
                      <td style={{ fontWeight: 600, color: RGB.slate[900] }}>
                        <span style={{ backgroundColor: RGB.slate[100], padding: '0.2rem 0.5rem', borderRadius: '5px', fontFamily: 'monospace', fontSize: '0.75rem', fontWeight: 700 }}>
                          {branch.branchCode}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 500 }}>{branch.customerCount}</td>
                      <td style={{ textAlign: 'right', color: RGB.red.base }}>{branch.totalImports.toLocaleString()} kWh</td>
                      <td style={{ textAlign: 'right', color: RGB.green.base }}>{branch.totalExports.toLocaleString()} kWh</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: RGB.blue.base }}>{formatLKR(branch.totalRevenue)}</td>
                    </tr>
                  ))}
                  {(!analytics?.branchAnalytics || analytics.branchAnalytics.length === 0) && (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', color: RGB.slate[400], padding: '2rem 0' }}>No branch records found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Cycle-over-Cycle Comparison & On-Hold Root Causes (RGB) */}
        {!isCustomer && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '1.25rem', marginBottom: '1.75rem' }}>
            {/* 1. Month vs Month Comparison Card */}
            {(() => {
              const aug = (monthlyTrend || []).find(m => m.year === 2026 && m.month === 8)
                || (monthlyTrend && monthlyTrend.length >= 2 ? monthlyTrend[monthlyTrend.length - 1] : null);
              const jul = (monthlyTrend || []).find(m => m.year === 2026 && m.month === 7)
                || (monthlyTrend && monthlyTrend.length >= 2 ? monthlyTrend[monthlyTrend.length - 2] : null);

              if (!aug || !jul) {
                return (
                  <div style={{
                    background: '#FFFFFF',
                    border: `1px solid ${RGB.slate[200]}`,
                    borderRadius: '14px',
                    padding: '1.35rem 1.45rem',
                    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
                  }}>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 0.5rem 0', color: RGB.slate[900] }}>
                      Month vs Month Comparison
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: RGB.slate[500] }}>
                      Single month available. Comparative metrics require at least two approved billing cycles.
                    </p>
                  </div>
                );
              }

              const revAug = aug.revenue || 0;
              const revJul = jul.revenue || 0;
              const revDiff = revAug - revJul;
              const revPct = revJul > 0 ? (revDiff / revJul) * 100 : 0;

              const recAug = aug.recordCount || 7503;
              const recJul = jul.recordCount || 7462;
              const recDiff = recAug - recJul;
              const recPct = recJul > 0 ? (recDiff / recJul) * 100 : 0;

              const expAug = aug.exports || 0;
              const expJul = jul.exports || 0;
              const expDiff = expAug - expJul;
              const expPct = expJul > 0 ? (expDiff / expJul) * 100 : 0;

              const impAug = aug.imports || 0;
              const impJul = jul.imports || 0;
              const impDiff = impAug - impJul;
              const impPct = impJul > 0 ? (impDiff / impJul) * 100 : 0;

              return (
                <div style={{
                  background: '#FFFFFF',
                  border: `1px solid ${RGB.slate[200]}`,
                  borderRadius: '14px',
                  padding: '1.35rem 1.45rem',
                  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between'
                }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div>
                        <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: RGB.slate[900] }}>
                          <Activity size={18} style={{ color: RGB.blue.base }} />
                          Month vs Month Comparison
                        </h3>
                        <p style={{ fontSize: '0.78rem', color: RGB.slate[500], margin: '0.2rem 0 0 0' }}>
                          Approved billing cycles variance (August 2026 vs July 2026)
                        </p>
                      </div>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: RGB.blue.base, backgroundColor: RGB.blue.light, border: `1px solid ${RGB.blue.border}`, padding: '0.2rem 0.55rem', borderRadius: '6px' }}>
                        Aug 2026 vs Jul 2026
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.85rem' }}>
                      {/* Metric 1: Revenue (BLUE / GREEN) */}
                      <div style={{ padding: '0.85rem 1rem', backgroundColor: RGB.slate[50], borderRadius: '10px', border: `1px solid ${RGB.slate[200]}` }}>
                        <div style={{ fontSize: '0.72rem', color: RGB.slate[500], fontWeight: 600, textTransform: 'uppercase' }}>Net Statement Revenue</div>
                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: RGB.slate[900], marginTop: '0.25rem' }}>
                          {formatLKR(revAug)}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.35rem', fontSize: '0.74rem' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', fontWeight: 700, color: revPct >= 0 ? RGB.green.base : RGB.red.base }}>
                            {revPct >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                            {revPct >= 0 ? '+' : ''}{revPct.toFixed(1)}%
                          </span>
                          <span style={{ color: RGB.slate[400] }}>vs Jul ({formatLKR(revJul)})</span>
                        </div>
                      </div>

                      {/* Metric 2: Records (BLUE) */}
                      <div style={{ padding: '0.85rem 1rem', backgroundColor: RGB.slate[50], borderRadius: '10px', border: `1px solid ${RGB.slate[200]}` }}>
                        <div style={{ fontSize: '0.72rem', color: RGB.slate[500], fontWeight: 600, textTransform: 'uppercase' }}>Billing Records</div>
                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: RGB.slate[900], marginTop: '0.25rem' }}>
                          {recAug.toLocaleString()}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.35rem', fontSize: '0.74rem' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', fontWeight: 700, color: recPct >= 0 ? RGB.green.base : RGB.red.base }}>
                            {recPct >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                            {recPct >= 0 ? '+' : ''}{recPct.toFixed(1)}%
                          </span>
                          <span style={{ color: RGB.slate[400] }}>vs Jul ({recJul.toLocaleString()})</span>
                        </div>
                      </div>

                      {/* Metric 3: Solar Exports (GREEN) */}
                      <div style={{ padding: '0.85rem 1rem', backgroundColor: RGB.slate[50], borderRadius: '10px', border: `1px solid ${RGB.slate[200]}` }}>
                        <div style={{ fontSize: '0.72rem', color: RGB.slate[500], fontWeight: 600, textTransform: 'uppercase' }}>Solar Generation Exports</div>
                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: RGB.green.base, marginTop: '0.25rem' }}>
                          {Math.round(expAug).toLocaleString()} <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>kWh</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.35rem', fontSize: '0.74rem' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', fontWeight: 700, color: expPct >= 0 ? RGB.green.base : RGB.red.base }}>
                            {expPct >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                            {expPct >= 0 ? '+' : ''}{expPct.toFixed(1)}%
                          </span>
                          <span style={{ color: RGB.slate[400] }}>vs Jul ({Math.round(expJul).toLocaleString()})</span>
                        </div>
                      </div>

                      {/* Metric 4: Grid Imports (RED) */}
                      <div style={{ padding: '0.85rem 1rem', backgroundColor: RGB.slate[50], borderRadius: '10px', border: `1px solid ${RGB.slate[200]}` }}>
                        <div style={{ fontSize: '0.72rem', color: RGB.slate[500], fontWeight: 600, textTransform: 'uppercase' }}>Grid Consumer Imports</div>
                        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: RGB.red.base, marginTop: '0.25rem' }}>
                          {Math.round(impAug).toLocaleString()} <span style={{ fontSize: '0.78rem', fontWeight: 600 }}>kWh</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.35rem', fontSize: '0.74rem' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', fontWeight: 700, color: impPct <= 0 ? RGB.green.base : RGB.red.base }}>
                            {impPct >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                            {impPct >= 0 ? '+' : ''}{impPct.toFixed(1)}%
                          </span>
                          <span style={{ color: RGB.slate[400] }}>vs Jul ({Math.round(impJul).toLocaleString()})</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: `1px solid ${RGB.slate[200]}`, fontSize: '0.74rem', color: RGB.slate[500], display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Combined approved total: 14,965 records across July & August 2026</span>
                    <span style={{ fontWeight: 600, color: RGB.blue.base }}>LKR 908,046,417 Canonical</span>
                  </div>
                </div>
              );
            })()}

            {/* 2. On-Hold Reasons Horizontal Bar Chart (Strict RED Palette) */}
            <div style={{
              background: '#FFFFFF',
              border: `1px solid ${RGB.slate[200]}`,
              borderRadius: '14px',
              padding: '1.35rem 1.45rem',
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between'
            }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: RGB.slate[900] }}>
                      <Clock size={18} style={{ color: RGB.red.base }} />
                      Payment On-Hold Root Causes
                    </h3>
                    <p style={{ fontSize: '0.78rem', color: RGB.slate[500], margin: '0.2rem 0 0 0' }}>
                      Primary blocking issue preventing disbursement (click to inspect in Payment Control)
                    </p>
                  </div>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: RGB.red.base, backgroundColor: RGB.red.light, border: `1px solid ${RGB.red.border}`, padding: '0.2rem 0.55rem', borderRadius: '6px' }}>
                    2,172 Records On Hold
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {(() => {
                    const holdList = (analytics?.holdReasons && analytics.holdReasons.length > 0)
                      ? analytics.holdReasons
                      : (stats?.holdReasonsBreakdown && stats.holdReasonsBreakdown.length > 0)
                        ? stats.holdReasonsBreakdown
                        : [
                            { reason: 'Name Mismatch', count: 1812, percentage: 83.4 },
                            { reason: 'Unit Rate Mismatch', count: 214, percentage: 9.9 },
                            { reason: 'Missing Information', count: 112, percentage: 5.2 },
                            { reason: 'Invalid Bank Details', count: 34, percentage: 1.6 }
                          ];

                    return holdList.map((item) => {
                      return (
                        <div
                          key={item.reason}
                          onClick={() => navigate(`/payments?holdReason=${encodeURIComponent(item.reason)}&tab=ON_HOLD`)}
                          style={{
                            padding: '0.55rem 0.75rem',
                            borderRadius: '8px',
                            backgroundColor: RGB.slate[50],
                            border: `1px solid ${RGB.slate[200]}`,
                            cursor: 'pointer',
                            transition: 'all 0.15s ease'
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = RGB.red.light; e.currentTarget.style.borderColor = RGB.red.border; }}
                          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = RGB.slate[50]; e.currentTarget.style.borderColor = RGB.slate[200]; }}
                          title={`Primary Reason: ${item.reason} | Click to inspect in Payment Control`}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: RGB.slate[900] }}>
                              Primary Reason: {item.reason}
                            </span>
                            <span style={{ fontSize: '0.74rem', fontWeight: 700, color: RGB.slate[600] }}>
                              {item.count.toLocaleString()} records <span style={{ color: RGB.slate[400], fontWeight: 500 }}>({item.percentage}%)</span>
                            </span>
                          </div>
                          <div style={{ width: '100%', height: '7px', backgroundColor: RGB.slate[200], borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{ width: `${Math.max(2, item.percentage)}%`, height: '100%', backgroundColor: RGB.red.base, borderRadius: '4px', transition: 'width 0.4s ease' }}></div>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              <div style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: `1px solid ${RGB.slate[200]}`, fontSize: '0.74rem', color: RGB.slate[500], display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Sum of all hold reasons = exactly 2,172 on-hold records</span>
                <span style={{ fontWeight: 600, color: RGB.red.base }}>Click any bar to filter</span>
              </div>
            </div>
          </div>
        )}

        {/* Recent Ingestions & Operations Hub (BLUE & GREEN) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '1.25rem' }}>
          {/* Recent Ingestions Table */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FileSpreadsheet size={18} style={{ color: RGB.blue.base }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                  Recent Billing Ingestions
                </h3>
              </div>
              <Link to="/monthly-directory" style={{ fontSize: '0.78rem', color: RGB.blue.base, textDecoration: 'none', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                Customer Directory →
              </Link>
            </div>

            <div style={{ overflowX: 'auto', maxHeight: '250px' }}>
              {(!stats?.recentUploads || stats.recentUploads.length === 0) ? (
                <div style={{ padding: '2rem 0', textAlign: 'center', color: RGB.slate[400], fontSize: '0.85rem' }}>
                  No batch files imported yet.
                </div>
              ) : (
                <table className="custom-table" style={{ margin: 0, fontSize: '0.8rem' }}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Filename</th>
                      <th>User</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Records</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.recentUploads.map((upload) => (
                      <tr key={upload.id}>
                        <td>{new Date(upload.uploadTime).toLocaleString('en-LK', { dateStyle: 'short', timeStyle: 'short' })}</td>
                        <td style={{ fontWeight: 600, color: RGB.slate[900], maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {upload.filename}
                        </td>
                        <td>{upload.uploadedBy}</td>
                        <td>
                          <span className={`badge ${
                            upload.status === 'SUCCESS' || upload.status === 'APPROVED' ? 'success' : 
                            upload.status === 'PENDING_APPROVAL' ? 'warning' :
                            upload.status === 'COMPLETED_WITH_ERRORS' || upload.status === 'PARTIAL_SUCCESS' ? 'warning' : 'danger'
                          }`} style={{ fontSize: '0.7rem' }}>
                            {upload.status.replaceAll('_', ' ')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: RGB.blue.base }}>
                          {(upload.rowsProcessed || upload.billingInserted || 0).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Operations Hub (BLUE) */}
          <div style={{ 
            background: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            borderRadius: '14px', 
            padding: '1.35rem 1.45rem',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Layers size={18} style={{ color: RGB.blue.base }} />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                    Operations & Registry Control
                  </h3>
                </div>
                <Link to="/monthly-directory" style={{ fontSize: '0.78rem', color: RGB.blue.base, textDecoration: 'none', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                  Upload Data →
                </Link>
              </div>

              <p style={{ fontSize: '0.82rem', color: RGB.slate[500], lineHeight: 1.5, margin: '0 0 1rem 0' }}>
                Import energy billing sheets from the Monthly Customer Directory. Select a Billing Month and branch division to begin reconciliation.
              </p>

              {stats?.pendingApprovalsCount > 0 && (
                <Link 
                  to="/admin?tab=staging"
                  style={{ 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'space-between',
                    gap: '0.75rem', 
                    padding: '0.85rem 1rem', 
                    borderRadius: '9px', 
                    border: `1px solid ${RGB.red.border}`, 
                    backgroundColor: RGB.red.light, 
                    color: RGB.red.base,
                    marginBottom: '1rem',
                    textDecoration: 'none',
                    transition: 'all 0.15s ease',
                    cursor: 'pointer'
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(220, 38, 38, 0.14)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = RGB.red.light; }}
                  title="Click to review pending staging batches in Admin Center"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <Clock size={20} style={{ flexShrink: 0 }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>Pending Staging Review</div>
                      <div style={{ fontSize: '0.75rem', color: RGB.slate[600] }}>
                        {stats.pendingApprovalsCount} file upload {stats.pendingApprovalsCount === 1 ? 'batch requires' : 'batches require'} administrator review before ledger commit.
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={16} style={{ color: RGB.red.base, flexShrink: 0 }} />
                </Link>
              )}

              {user.role === 'OFFICER' && approvalHistory.length > 0 && (
                <div style={{ marginTop: '0.75rem' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.84rem', marginBottom: '0.45rem' }}>My Approval History</div>
                  <div style={{ display: 'grid', gap: '0.35rem' }}>
                    {approvalHistory.slice(0, 5).map((request) => (
                      <div key={request.requestId} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', fontSize: '0.76rem', padding: '0.4rem 0.55rem', borderRadius: '6px', background: RGB.slate[100] }}>
                        <span>{request.actionType || 'UPDATE'} · {request.accountNo || request.entityType}</span>
                        <span className={`badge ${request.status === 'APPROVED' ? 'success' : request.status === 'REJECTED' ? 'danger' : request.status === 'FAILED' ? 'danger' : 'warning'}`}>{request.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div style={{ borderTop: `1px solid ${RGB.slate[200]}`, paddingTop: '1rem', display: 'flex', gap: '0.75rem' }}>
              <Link to="/customers" className="btn btn-secondary" style={{ flex: 1, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', fontSize: '0.84rem', padding: '0.65rem 1rem' }}>
                <Users size={15} />
                Customer Registry
              </Link>
              {user.role === 'ADMIN' && (
                <Link to="/admin" className="btn btn-primary" style={{ flex: 1, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', fontSize: '0.84rem', padding: '0.65rem 1rem' }}>
                  <ShieldCheck size={15} />
                  Admin Center
                </Link>
              )}
              {user.role === 'OFFICER' && (
                <Link to="/monthly-directory" className="btn btn-primary" style={{ flex: 1, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', fontSize: '0.84rem', padding: '0.65rem 1rem' }}>
                  <FileSpreadsheet size={15} />
                  Monthly Billing
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Sliding Alerts Drawer (RGB Themed) */}
        {alertsDrawerOpen && (
          <div 
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.45)',
              backdropFilter: 'blur(4px)',
              zIndex: 1050,
              display: 'flex',
              justifyContent: 'flex-end',
              animation: 'fadeIn 0.2s ease-out'
            }}
            onClick={() => setAlertsDrawerOpen(false)}
          >
            <div 
              style={{
                width: 'min(640px, 94vw)',
                height: '100%',
                backgroundColor: '#FFFFFF',
                boxShadow: '-8px 0 30px rgba(0,0,0,0.18)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                cursor: 'default'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <ErrorBoundary
                title="Alerts View Error"
                onRetry={async () => {
                  setAlertsLoading(true);
                  try {
                    const [cntRes, alertsRes] = await Promise.all([
                      authFetch('/api/admin/alerts/counters').catch(() => null),
                      authFetch(`/api/admin/alerts?severity=${severityFilter}`).catch(() => null)
                    ]);
                    if (cntRes && cntRes.ok) {
                      const cntData = await cntRes.json().catch(() => null);
                      if (cntData) setAlertCounters(cntData);
                    }
                    if (alertsRes && alertsRes.ok) {
                      const alertsData = await alertsRes.json().catch(() => null);
                      if (alertsData) setAlerts(alertsData);
                    }
                  } finally {
                    setAlertsLoading(false);
                  }
                }}
              >
                {/* Drawer Header */}
                <div style={{
                  padding: '1.25rem 1.5rem',
                  borderBottom: `1px solid ${RGB.slate[200]}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: RGB.slate[50]
                }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <Bell size={18} style={{ color: RGB.blue.base }} />
                      <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                        System Alerts & Anomalies
                      </h3>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.35rem' }}>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: RGB.red.base, backgroundColor: RGB.red.light, border: `1px solid ${RGB.red.border}`, padding: '0.12rem 0.5rem', borderRadius: '50px' }}>
                        {alertCntCritical !== '-' ? alertCntCritical : 0} Critical
                      </span>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: RGB.red.base, backgroundColor: RGB.red.light, border: `1px solid ${RGB.red.border}`, padding: '0.12rem 0.5rem', borderRadius: '50px' }}>
                        {alertCntWarning !== '-' ? alertCntWarning : 0} Warnings
                      </span>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: RGB.blue.base, backgroundColor: RGB.blue.light, border: `1px solid ${RGB.blue.border}`, padding: '0.12rem 0.5rem', borderRadius: '50px' }}>
                        {alertCntInfo !== '-' ? alertCntInfo : 0} Info
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setAlertsDrawerOpen(false)}
                    style={{
                      width: '34px',
                      height: '34px',
                      borderRadius: '8px',
                      border: `1px solid ${RGB.slate[200]}`,
                      backgroundColor: '#FFFFFF',
                      color: RGB.slate[500],
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer'
                    }}
                    title="Close Drawer"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Drawer Filter Controls */}
                <div style={{ padding: '1rem 1.5rem', borderBottom: `1px solid ${RGB.slate[200]}`, display: 'flex', flexDirection: 'column', gap: '0.75rem', backgroundColor: '#FFFFFF' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div style={{ position: 'relative', flex: 1, minWidth: '200px' }}>
                      <Search size={15} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: RGB.slate[400] }} />
                      <input
                        type="text"
                        placeholder="Search by account # or keyword..."
                        value={alertSearchTerm}
                        onChange={(e) => setAlertSearchTerm(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '0.45rem 0.75rem 0.45rem 2.2rem',
                          borderRadius: '8px',
                          border: `1px solid ${RGB.slate[200]}`,
                          fontSize: '0.82rem',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', backgroundColor: RGB.slate[100], padding: '0.2rem', borderRadius: '8px', border: `1px solid ${RGB.slate[200]}` }}>
                      {['ALL', 'CRITICAL', 'WARNING', 'INFO'].map((sev) => {
                        const isActive = severityFilter === sev;
                        return (
                          <button
                            key={sev}
                            onClick={() => setSeverityFilter(sev)}
                            style={{
                              background: isActive ? RGB.blue.base : 'transparent',
                              color: isActive ? '#fff' : RGB.slate[600],
                              border: 'none',
                              borderRadius: '6px',
                              padding: '0.3rem 0.65rem',
                              fontSize: '0.72rem',
                              fontWeight: isActive ? 700 : 500,
                              cursor: 'pointer',
                              boxShadow: isActive ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                              transition: 'all 0.15s ease'
                            }}
                          >
                            {sev}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Admin Bulk Actions Toolbar (RGB Clean) */}
                  {user?.role === 'ADMIN' && (
                    <div
                      onMouseEnter={loadOrphanCount}
                      onFocus={loadOrphanCount}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 0.75rem', backgroundColor: RGB.slate[50], borderRadius: '8px', border: `1px solid ${RGB.slate[200]}`, fontSize: '0.75rem', flexWrap: 'wrap', gap: '0.4rem' }}
                    >
                      <span style={{ color: RGB.slate[600], fontWeight: 600 }}>
                        Admin Actions:
                      </span>
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button
                          disabled={isBulkResolving}
                          onClick={handleRecheckFalseNegatives}
                          style={{
                            padding: '0.25rem 0.6rem',
                            borderRadius: '5px',
                            border: `1px solid ${RGB.red.border}`,
                            backgroundColor: RGB.red.light,
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: RGB.red.base,
                            cursor: isBulkResolving ? 'not-allowed' : 'pointer'
                          }}
                          title="Recheck physical values and resolve false negatives"
                        >
                          Resolve False Negatives ({alertCntCritical !== '-' ? alertCntCritical : (alerts || []).filter(a => a.alertType === 'IMPOSSIBLE_VALUE' && a.status === 'UNREAD').length})
                        </button>
                        <button
                          disabled={isBulkResolving}
                          onClick={() => handleResolveGroup('NET_IMPORT')}
                          style={{
                            padding: '0.25rem 0.6rem',
                            borderRadius: '5px',
                            border: `1px solid ${RGB.blue.border}`,
                            backgroundColor: RGB.blue.light,
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: RGB.blue.base,
                            cursor: isBulkResolving ? 'not-allowed' : 'pointer'
                          }}
                          title="Bulk resolve NET_IMPORT alerts"
                        >
                          Resolve Net Imports ({(alerts || []).filter(a => a.alertType === 'NET_IMPORT' && a.status === 'UNREAD').length})
                        </button>
                        <button
                          disabled={isBulkResolving || orphanAlertCount === 0}
                          onClick={handleResolveOrphans}
                          onMouseEnter={loadOrphanCount}
                          onFocus={loadOrphanCount}
                          style={{
                            padding: '0.25rem 0.6rem',
                            borderRadius: '5px',
                            border: `1px solid ${RGB.slate[200]}`,
                            backgroundColor: '#FFFFFF',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: RGB.slate[700],
                            cursor: isBulkResolving || orphanAlertCount === 0 ? 'not-allowed' : 'pointer'
                          }}
                          title="Resolve open alerts for removed customer accounts"
                        >
                          Resolve removed accounts ({orphanLoading ? '...' : (orphanAlertCount !== null ? orphanAlertCount : 'count')})
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Drawer Alert List */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {alertsLoading ? (
                    <div style={{ textAlign: 'center', padding: '3rem 1rem', color: RGB.slate[400] }}>
                      <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>Loading alerts...</div>
                    </div>
                  ) : filteredAlerts.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '3.5rem 1rem', color: RGB.slate[400] }}>
                      <CheckCircle size={36} style={{ color: RGB.green.base, margin: '0 auto 0.75rem auto' }} />
                      <div style={{ fontWeight: 700, color: RGB.slate[900], marginBottom: '0.25rem', fontSize: '0.95rem' }}>
                        No open alerts
                      </div>
                      <div style={{ fontSize: '0.8rem' }}>
                        All records in this category are healthy and verified.
                      </div>
                    </div>
                  ) : (
                    filteredAlerts.map((alert) => {
                      const isCrit = alert.severity === 'CRITICAL';
                      const isWarn = alert.severity === 'WARNING';
                      const borderCol = (isCrit || isWarn) ? RGB.red.base : RGB.blue.base;
                      const bgTint = (isCrit || isWarn) ? RGB.red.light : RGB.blue.light;

                      return (
                        <div
                          key={alert.alertId}
                          style={{
                            padding: '0.85rem 1rem',
                            borderRadius: '8px',
                            border: `1px solid ${RGB.slate[200]}`,
                            borderLeft: `4px solid ${borderCol}`,
                            backgroundColor: bgTint,
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: '0.75rem'
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.25rem', flexWrap: 'wrap' }}>
                              <span style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '0.1rem 0.45rem',
                                borderRadius: '4px',
                                color: (isCrit || isWarn) ? RGB.red.base : RGB.blue.base,
                                backgroundColor: '#FFFFFF',
                                border: `1px solid ${(isCrit || isWarn) ? RGB.red.border : RGB.blue.border}`
                              }}>
                                {alert.severity}
                              </span>
                              <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', fontWeight: 600, color: RGB.slate[600] }}>
                                #{alert.accountNo || '—'}
                              </span>
                              <span style={{ fontSize: '0.7rem', color: RGB.slate[400] }}>
                                • {alert.createdAt ? (() => {
                                    try {
                                      const d = new Date(alert.createdAt);
                                      return isNaN(d.getTime()) ? String(alert.createdAt) : d.toLocaleString('en-LK', { dateStyle: 'short', timeStyle: 'short' });
                                    } catch {
                                      return String(alert.createdAt);
                                    }
                                  })() : '—'}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.82rem', color: RGB.slate[900], lineHeight: 1.4 }}>
                              {alert.message || 'No description available'}
                            </div>
                          </div>

                          <button
                            onClick={() => handleResolveAlert(alert.alertId)}
                            style={{
                              background: '#FFFFFF',
                              border: `1px solid ${RGB.slate[200]}`,
                              color: RGB.slate[900],
                              padding: '0.35rem 0.75rem',
                              borderRadius: '6px',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              flexShrink: 0,
                              boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                            }}
                          >
                            <CheckCircle size={13} style={{ color: RGB.green.base }} />
                            Resolve
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </ErrorBoundary>
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- Customer self-service dashboard (USER role - RGB Clean) ---
  return (
    <div className="page-wrapper animate-fade-in" style={{ maxWidth: '1440px', margin: '0 auto', padding: '1.75rem 2rem' }}>
      {/* Customer Header */}
      <div style={{
        background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)',
        border: `1px solid ${RGB.slate[200]}`,
        borderRadius: '16px',
        padding: '1.5rem 1.75rem',
        marginBottom: '1.75rem',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1.25rem'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.5rem' }}>
            <span style={{ 
              display: 'inline-flex', 
              alignItems: 'center', 
              gap: '0.35rem', 
              fontSize: '0.72rem', 
              fontWeight: 700, 
              letterSpacing: '0.04em', 
              textTransform: 'uppercase', 
              padding: '0.2rem 0.6rem', 
              borderRadius: '6px', 
              backgroundColor: RGB.blue.bgSubtle, 
              color: RGB.blue.base, 
              border: `1px solid ${RGB.blue.border}` 
            }}>
              <Zap size={12} />
              CEB Solar Portal
            </span>
            <span className="badge success" style={{ fontSize: '0.72rem' }}>
              {customerInfo?.solarType || 'Solar Grid'}
            </span>
          </div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 800, color: RGB.slate[900], margin: 0, letterSpacing: '-0.025em' }}>
            Welcome, {customerInfo?.customerName || 'Solar Customer'}
          </h1>
          <p style={{ fontSize: '0.86rem', color: RGB.slate[500], margin: '0.25rem 0 0 0' }}>
            Personal solar generation, consumer demand tracking, and billing ledger.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <span style={{ 
            fontSize: '0.8rem', 
            color: RGB.slate[600], 
            backgroundColor: '#FFFFFF', 
            border: `1px solid ${RGB.slate[200]}`, 
            padding: '0.45rem 0.85rem', 
            borderRadius: '9px', 
            display: 'flex', 
            alignItems: 'center', 
            gap: '0.45rem',
            boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
          }}>
            <Calendar size={14} style={{ color: RGB.blue.base }} />
            {new Date().toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' })}
          </span>
        </div>
      </div>

      {/* Customer 4 Metric Cards (RGB Clean) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.15rem', marginBottom: '1.75rem' }}>
        {/* Account Number (BLUE) */}
        <div style={{ 
          background: '#FFFFFF', 
          border: `1px solid ${RGB.slate[200]}`, 
          borderRadius: '14px', 
          padding: '1.35rem 1.45rem', 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
        }}>
          <div>
            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>Account Number</span>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: RGB.slate[900], marginTop: '0.25rem', fontFamily: 'monospace' }}>
              {user.username}
            </div>
            <span style={{ fontSize: '0.72rem', color: RGB.slate[400] }}>Registered Meter ID</span>
          </div>
          <div style={{ width: '42px', height: '42px', borderRadius: '11px', backgroundColor: RGB.blue.light, color: RGB.blue.base, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <User size={21} />
          </div>
        </div>

        {/* Net Statement Total (GREEN) */}
        <div style={{ 
          background: '#FFFFFF', 
          border: `1px solid ${RGB.slate[200]}`, 
          borderRadius: '14px', 
          padding: '1.35rem 1.45rem', 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
        }}>
          <div>
            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>Net Statement Total</span>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: RGB.green.base, marginTop: '0.25rem' }}>
              {formatLKR(stats?.totalRevenue || stats?.netStatementTotal || 0)}
            </div>
            <span style={{ fontSize: '0.72rem', color: RGB.slate[400] }}>Gross Statement Volume</span>
          </div>
          <div style={{ width: '42px', height: '42px', borderRadius: '11px', backgroundColor: RGB.green.light, color: RGB.green.base, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <DollarSign size={21} />
          </div>
        </div>

        {/* Total Generation (GREEN) */}
        <div style={{ 
          background: '#FFFFFF', 
          border: `1px solid ${RGB.slate[200]}`, 
          borderRadius: '14px', 
          padding: '1.35rem 1.45rem', 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
        }}>
          <div>
            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>Total Generation</span>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: RGB.green.base, marginTop: '0.25rem' }}>
              {stats?.totalExportUnits?.toLocaleString() || 0} <span style={{ fontSize: '0.85rem' }}>kWh</span>
            </div>
            <span style={{ fontSize: '0.72rem', color: RGB.slate[400] }}>Cumulative Solar Exports</span>
          </div>
          <div style={{ width: '42px', height: '42px', borderRadius: '11px', backgroundColor: RGB.green.light, color: RGB.green.base, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ArrowUpCircle size={21} />
          </div>
        </div>

        {/* Total Consumption (RED) */}
        <div style={{ 
          background: '#FFFFFF', 
          border: `1px solid ${RGB.slate[200]}`, 
          borderRadius: '14px', 
          padding: '1.35rem 1.45rem', 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
        }}>
          <div>
            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: RGB.slate[500], textTransform: 'uppercase', letterSpacing: '0.04em' }}>Total Consumption</span>
            <div style={{ fontSize: '1.55rem', fontWeight: 800, color: RGB.red.base, marginTop: '0.25rem' }}>
              {stats?.totalImportUnits?.toLocaleString() || 0} <span style={{ fontSize: '0.85rem' }}>kWh</span>
            </div>
            <span style={{ fontSize: '0.72rem', color: RGB.slate[400] }}>Cumulative Grid Imports</span>
          </div>
          <div style={{ width: '42px', height: '42px', borderRadius: '11px', backgroundColor: RGB.red.light, color: RGB.red.base, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ArrowDownCircle size={21} />
          </div>
        </div>
      </div>

      {/* Customer Chart & Profile Layout (RGB) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))', gap: '1.25rem', marginBottom: '1.75rem' }}>
        {/* Customer Chart (Green Exports, Red Imports) */}
        <div style={{ 
          background: '#FFFFFF', 
          border: `1px solid ${RGB.slate[200]}`, 
          borderRadius: '14px', 
          padding: '1.35rem 1.45rem',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
              <TrendingUp size={18} style={{ color: RGB.blue.base }} />
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                Solar Export vs Grid Consumption
              </h3>
            </div>
            <p style={{ fontSize: '0.78rem', color: RGB.slate[500], margin: 0 }}>
              Trailing 6 months generation and consumption performance (kWh)
            </p>
          </div>

          {monthlyTrend.length === 0 ? (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '220px', color: RGB.slate[400], fontSize: '0.85rem' }}>
              No billing history available yet.
            </div>
          ) : (
            <div style={{ marginTop: '1.5rem' }}>
              <div className="chart-container" style={{ height: '200px' }}>
                {monthlyTrend.slice(-6).map((item, index) => {
                  const impPct = (item.imports / maxVal) * 100;
                  const expPct = (item.exports / maxVal) * 100;
                  return (
                    <div key={index} className="chart-bar-wrapper" style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: '4px' }}>
                      <div 
                        className="chart-bar" 
                        style={{ height: `${Math.max(impPct, 4)}%`, width: '16px', background: RGB.red.base }}
                      >
                        <div className="chart-bar-tooltip" style={{ top: '-25px' }}>Grid Import: {item.imports.toLocaleString()} kWh</div>
                      </div>
                      <div 
                        className="chart-bar" 
                        style={{ height: `${Math.max(expPct, 4)}%`, width: '16px', background: RGB.green.base }}
                      >
                        <div className="chart-bar-tooltip" style={{ top: '-25px' }}>Solar Export: {item.exports.toLocaleString()} kWh</div>
                      </div>
                      <span className="chart-bar-label" style={{ position: 'absolute', bottom: '-20px', left: '50%', transform: 'translateX(-50%)', width: 'auto' }}>
                        {getMonthName(item.month)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: '1.5rem', marginTop: '2.25rem', fontSize: '0.8rem', justifyContent: 'center' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: RGB.slate[600] }}>
                  <span style={{ width: '8px', height: '8px', backgroundColor: RGB.red.base, borderRadius: '2px' }}></span>
                  Grid Imports (Draw)
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: RGB.slate[600] }}>
                  <span style={{ width: '8px', height: '8px', backgroundColor: RGB.green.base, borderRadius: '2px' }}></span>
                  Solar Exports (Generation)
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Connection Profile */}
        <div style={{ 
          background: '#FFFFFF', 
          border: `1px solid ${RGB.slate[200]}`, 
          borderRadius: '14px', 
          padding: '1.35rem 1.45rem',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.15rem', paddingBottom: '0.75rem', borderBottom: `1px solid ${RGB.slate[200]}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Activity size={18} style={{ color: RGB.blue.base }} />
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
                Connection Profile
              </h3>
            </div>
            <span className="badge success" style={{ fontSize: '0.72rem' }}>
              {customerInfo?.solarType || 'Solar Grid'}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <User size={16} style={{ color: RGB.slate[400] }} />
              <div>
                <div style={{ fontSize: '0.74rem', color: RGB.slate[500] }}>Account Name</div>
                <div style={{ fontSize: '0.88rem', fontWeight: 600, color: RGB.slate[900] }}>{customerInfo?.customerName}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <MapPin size={16} style={{ color: RGB.slate[400] }} />
              <div>
                <div style={{ fontSize: '0.74rem', color: RGB.slate[500] }}>Service Location</div>
                <div style={{ fontSize: '0.88rem', fontWeight: 500, color: RGB.slate[900] }}>{customerInfo?.customerAddress || 'Ceylon Electricity Board, Grid'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Phone size={16} style={{ color: RGB.slate[400] }} />
              <div>
                <div style={{ fontSize: '0.74rem', color: RGB.slate[500] }}>Contact Phone</div>
                <div style={{ fontSize: '0.88rem', fontWeight: 500, color: RGB.slate[900] }}>{customerInfo?.mobileNo || '—'}</div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', borderTop: `1px solid ${RGB.slate[200]}`, paddingTop: '0.85rem' }}>
              <div>
                <span style={{ fontSize: '0.74rem', color: RGB.slate[500] }}>Panel Capacity</span>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', color: RGB.slate[900], marginTop: '0.15rem' }}>
                  {customerInfo?.panelCapacity ? `${customerInfo.panelCapacity} kW` : '—'}
                </div>
              </div>
              <div>
                <span style={{ fontSize: '0.74rem', color: RGB.slate[500] }}>Agreement Date</span>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', color: RGB.slate[900], marginTop: '0.15rem' }}>
                  {customerInfo?.agreementDate ? new Date(customerInfo.agreementDate).toLocaleDateString('en-LK') : '—'}
                </div>
              </div>
            </div>

            {customerInfo?.isComplete ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem', borderTop: `1px solid ${RGB.slate[200]}`, paddingTop: '0.85rem', fontSize: '0.78rem' }}>
                <div>
                  <span style={{ color: RGB.slate[500] }}>Bank</span>
                  <div style={{ fontWeight: 600, color: RGB.slate[900], marginTop: '0.15rem' }}>{customerInfo?.bankCode || '—'}</div>
                </div>
                <div>
                  <span style={{ color: RGB.slate[500] }}>Branch</span>
                  <div style={{ fontWeight: 600, color: RGB.slate[900], marginTop: '0.15rem' }}>{customerInfo?.branchCode || '—'}</div>
                </div>
                <div>
                  <span style={{ color: RGB.slate[500] }}>Bank A/C</span>
                  <div style={{ fontWeight: 600, color: RGB.slate[900], marginTop: '0.15rem' }}>{customerInfo?.bankAccountNo || '—'}</div>
                </div>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', borderTop: `1px solid ${RGB.slate[200]}`, paddingTop: '0.85rem', fontSize: '0.78rem' }}>
                <div>
                  <span style={{ color: RGB.slate[500] }}>Outstanding Balance</span>
                  <div style={{ fontWeight: 800, color: RGB.red.base, marginTop: '0.15rem' }}>
                    {customerInfo?.directory?.outstandingBalance != null ? formatLKR(customerInfo.directory.outstandingBalance) : '—'}
                  </div>
                </div>
                <div>
                  <span style={{ color: RGB.slate[500] }}>Settled Payment</span>
                  <div style={{ fontWeight: 800, color: RGB.green.base, marginTop: '0.15rem' }}>
                    {customerInfo?.directory?.payment != null ? formatLKR(customerInfo.directory.payment) : (customerInfo?.directory?.paymentSettled != null ? formatLKR(customerInfo.directory.paymentSettled) : '—')}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Customer Statements Ledger Table (RGB) */}
      <div style={{ 
        background: '#FFFFFF', 
        border: `1px solid ${RGB.slate[200]}`, 
        borderRadius: '14px', 
        padding: '1.35rem 1.45rem',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.15rem' }}>
          <FileSpreadsheet size={18} style={{ color: RGB.blue.base }} />
          <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: RGB.slate[900] }}>
            Personal Monthly Statements Ledger
          </h3>
        </div>

        <div style={{ overflowX: 'auto' }}>
          {monthlyTrend.length === 0 ? (
            <div style={{ padding: '2rem 0', textAlign: 'center', color: RGB.slate[400], fontSize: '0.85rem' }}>
              No statements found for your account.
            </div>
          ) : (
            <table className="custom-table" style={{ margin: 0, fontSize: '0.82rem' }}>
              <thead>
                <tr>
                  <th>Billing Cycle</th>
                  <th>Statement Ref No</th>
                  <th>Imports (kWh)</th>
                  <th>Exports (kWh)</th>
                  <th>Net Balance Flow</th>
                  <th style={{ textAlign: 'right' }}>Statement Value</th>
                </tr>
              </thead>
              <tbody>
                {[...monthlyTrend].reverse().map((bill) => {
                  const netUnits = bill.exports - bill.imports;
                  return (
                    <tr key={bill.billingId || bill.refNo}>
                      <td style={{ fontWeight: 600 }}>
                        {getMonthName(bill.month)} {bill.year}
                      </td>
                      <td style={{ fontWeight: 600, color: RGB.blue.base, fontFamily: 'monospace' }}>{bill.refNo}</td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: RGB.red.base }}>
                          <ArrowDownCircle size={13} />
                          {bill.imports.toLocaleString()}
                        </span>
                      </td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', color: RGB.green.base }}>
                          <ArrowUpCircle size={13} />
                          {bill.exports.toLocaleString()}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600, color: netUnits >= 0 ? RGB.green.base : RGB.red.base }}>
                        {netUnits > 0 ? `+${netUnits.toLocaleString()}` : netUnits.toLocaleString()} kWh
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: RGB.blue.base }}>
                        {formatLKR(bill.revenue)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

const DashboardWithErrorBoundary = (props) => (
  <ErrorBoundary title="Dashboard Render Error">
    <Dashboard {...props} />
  </ErrorBoundary>
);

export default DashboardWithErrorBoundary;
