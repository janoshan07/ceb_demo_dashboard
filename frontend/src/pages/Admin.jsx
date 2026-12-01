import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { 
  ShieldAlert, 
  Users, 
  ListTodo, 
  UserPlus, 
  Trash2, 
  Clock, 
  AlertCircle,
  CheckCircle2,
  FileCheck2,
  FileSpreadsheet,
  ThumbsUp,
  ThumbsDown,
  ArrowLeft,
  Lock,
  Eye,
  EyeOff,
  RefreshCw
} from 'lucide-react';
import StagingReview from './StagingReview';

// Client-side Hash Cache for instant 0ms tab switching and audit log rendering
const auditLogsHashCache = new Map();

const Admin = () => {
  const navigate = useNavigate();
  const { authFetch, user } = useAuth();
  const { showToast } = useToast();

  // Navigation Tab State
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(
    tabParam && ['staging', 'approvals', 'users', 'logs'].includes(tabParam) ? tabParam : 'staging'
  );

  useEffect(() => {
    if (tabParam && ['staging', 'approvals', 'users', 'logs'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);


  // Users Management State
  const [usersList, setUsersList] = useState([]);
  const [userLoading, setUserLoading] = useState(false);
  
  // New User Form State
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newRole, setNewRole] = useState('USER');
  const [userError, setUserError] = useState(null);
  const [userSuccess, setUserSuccess] = useState(null);

  // Audit Logs State
  const [auditLogs, setAuditLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState(null);

  // Approvals State
  const [approvalsList, setApprovalsList] = useState([]);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [approvalsError, setApprovalsError] = useState(null);

  // Custom Dialog Modal State
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    type: 'warning', // danger, success, warning, info
    onConfirm: null,
    isAlertOnly: false
  });

  const fetchUsers = async () => {
    try {
      setUserLoading(true);
      const res = await authFetch('/api/admin/users');
      if (res.ok) {
        const data = await res.json();
        setUsersList(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setUserLoading(false);
    }
  };

  const [visibleLogsCount, setVisibleLogsCount] = useState(50);

  const fetchLogs = async (forceRefresh = false) => {
    if (!forceRefresh && auditLogsHashCache.has('logs')) {
      const cached = auditLogsHashCache.get('logs');
      setAuditLogs(cached);
      setLogsLoading(false);
      // Fast background refresh without displaying loading shimmer
      authFetch('/api/admin/audit-logs')
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (Array.isArray(data)) {
            auditLogsHashCache.set('logs', data);
            setAuditLogs(data);
          }
        })
        .catch(console.error);
      return;
    }

    try {
      setLogsLoading(true);
      setLogsError(null);
      const res = await authFetch('/api/admin/audit-logs');
      if (!res.ok) {
        throw new Error('Failed to retrieve system audit logs.');
      }
      const data = await res.json();
      auditLogsHashCache.set('logs', data);
      setAuditLogs(data);
    } catch (err) {
      setLogsError(err.message || 'Error occurred while fetching audit logs.');
    } finally {
      setLogsLoading(false);
    }
  };

  const fetchApprovals = async () => {
    try {
      setApprovalsLoading(true);
      setApprovalsError(null);
      const res = await authFetch('/api/admin/approvals');
      if (!res.ok) {
        throw new Error('Failed to load pending approvals.');
      }
      const data = await res.json();
      setApprovalsList(data);
    } catch (err) {
      setApprovalsError(err.message || 'Error occurred while loading approvals.');
    } finally {
      setApprovalsLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      if (activeTab === 'users') {
        fetchUsers();
      } else if (activeTab === 'logs') {
        fetchLogs();
      } else if (activeTab === 'approvals') {
        fetchApprovals();
      }
    }
  }, [activeTab]);

  const handleAddUser = async (e) => {
    e.preventDefault();
    setUserError(null);
    setUserSuccess(null);

    if (!newUsername.trim() || !newPassword.trim() || !newRole) {
      setUserError('All fields are required.');
      return;
    }

    try {
      const res = await authFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword.trim(),
          role: newRole
        })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to create user.');
      }

      const successMsg = `Account for ${newUsername} has been registered.`;
      setUserSuccess(successMsg);
      showToast(successMsg, 'success');
      setNewUsername('');
      setNewPassword('');
      setNewRole('USER');
      fetchUsers();
    } catch (err) {
      const errMsg = err.message || 'Failed to register account.';
      setUserError(errMsg);
      showToast(errMsg, 'error');
    }
  };

  const executeDeleteUser = async (userId) => {
    try {
      const res = await authFetch(`/api/admin/users/${userId}`, {
        method: 'DELETE'
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || 'Failed to delete user.');
      }

      const successMsg = 'User account removed.';
      setUserSuccess(successMsg);
      showToast(successMsg, 'success');
      fetchUsers();
    } catch (err) {
      const errMsg = err.message || 'Failed to delete user.';
      setUserError(errMsg);
      showToast(errMsg, 'error');
    }
  };

  const handleDeleteUser = (userId, usernameToDelete) => {
    if (usernameToDelete === user?.username) {
      setConfirmModal({
        isOpen: true,
        title: 'Security Violation',
        message: 'You cannot delete your currently logged-in account.',
        type: 'danger',
        isAlertOnly: true,
        onConfirm: null
      });
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: 'Delete User Account',
      message: `Are you sure you want to permanently delete user "${usernameToDelete}"? This action cannot be undone.`,
      type: 'danger',
      isAlertOnly: false,
      onConfirm: () => executeDeleteUser(userId)
    });
  };

  const executeApprove = async (requestId) => {
    setUserError(null);
    setUserSuccess(null);
    try {
      const res = await authFetch(`/api/admin/approvals/${requestId}/approve`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to approve request.');
      }
      const successMsg = 'Approval successfully applied to database.';
      setUserSuccess(successMsg);
      showToast(successMsg, 'success');
      fetchApprovals();
    } catch (err) {
      const errMsg = err.message || 'Approval operation failed.';
      setUserError(errMsg);
      showToast(errMsg, 'error');
    }
  };

  const handleApprove = (requestId) => {
    setConfirmModal({
      isOpen: true,
      title: 'Approve Modification Request',
      message: 'Are you sure you want to approve this request and apply edits to the live database?',
      type: 'success',
      isAlertOnly: false,
      onConfirm: () => executeApprove(requestId)
    });
  };

  const executeReject = async (requestId) => {
    setUserError(null);
    setUserSuccess(null);
    try {
      const res = await authFetch(`/api/admin/approvals/${requestId}/reject`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to reject request.');
      }
      const successMsg = 'Changes successfully rejected and discarded.';
      setUserSuccess(successMsg);
      showToast(successMsg, 'success');
      fetchApprovals();
    } catch (err) {
      const errMsg = err.message || 'Rejection operation failed.';
      setUserError(errMsg);
      showToast(errMsg, 'error');
    }
  };

  const handleReject = (requestId) => {
    setConfirmModal({
      isOpen: true,
      title: 'Reject Modification Request',
      message: 'Are you sure you want to reject and discard these changes?',
      type: 'warning',
      isAlertOnly: false,
      onConfirm: () => executeReject(requestId)
    });
  };

  const renderCompareValues = (oldJson, newJson, actionType, entityType) => {
    try {
      const oldVals = JSON.parse(oldJson);
      
      if (actionType === 'DELETE') {
        if (entityType === 'MONTHLY_DIRECTORY') {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', backgroundColor: 'rgba(239, 68, 68, 0.05)', padding: '0.85rem', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
              <div style={{ color: 'var(--danger)', fontWeight: 700, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
                Pending Permanent Deletion
              </div>
              <div style={{ fontSize: '0.82rem' }}>
                <strong>Dataset:</strong> {oldVals.datasetName}
              </div>
              <div style={{ fontSize: '0.82rem' }}>
                <strong>Billing Month:</strong> {oldVals.billingMonth || '—'}
              </div>
              <div style={{ fontSize: '0.82rem' }}>
                <strong>Division/Location:</strong> {oldVals.division || '—'}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.35rem', fontStyle: 'italic' }}>
                Approving this will delete the snapshot, associated billing records, and automatically delete or update corresponding customer profiles in the Customer Directory.
              </div>
            </div>
          );
        } else {
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', backgroundColor: 'rgba(239, 68, 68, 0.05)', padding: '0.85rem', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
              <div style={{ color: 'var(--danger)', fontWeight: 700, fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
                Pending Deletion
              </div>
              {Object.entries(oldVals).map(([key, val]) => {
                if (val === null || val === '') return null;
                const formattedKey = key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase());
                return (
                  <div key={key} style={{ fontSize: '0.8rem', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>{formattedKey}:</span>
                    <span style={{ fontWeight: 500 }}>{String(val)}</span>
                  </div>
                );
              })}
            </div>
          );
        }
      }

      const newVals = JSON.parse(newJson);
      const keys = Object.keys(newVals);
      
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', backgroundColor: 'var(--bg-primary)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', marginTop: '0.5rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', fontWeight: 600, fontSize: '0.8rem', color: 'var(--text-secondary)', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.35rem', marginBottom: '0.35rem' }}>
            <span>Field Attribute</span>
            <span>Current Value</span>
            <span>Proposed Value</span>
          </div>
          {keys.map((key) => {
            const oldVal = oldVals[key];
            const newVal = newVals[key];
            
            // Format labels for key
            const formattedKey = key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase());
            
            if (String(oldVal) !== String(newVal)) {
              return (
                <div key={key} style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', fontSize: '0.85rem', padding: '0.25rem 0' }}>
                  <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{formattedKey}</span>
                  <span style={{ color: 'var(--danger)', textDecoration: 'line-through' }}>
                    {oldVal === null || oldVal === '' ? '—' : String(oldVal)}
                  </span>
                  <span style={{ color: 'var(--success)', fontWeight: 600 }}>
                    {newVal === null || newVal === '' ? '—' : String(newVal)}
                  </span>
                </div>
              );
            }
            return null;
          })}
        </div>
      );
    } catch (e) {
      return <span style={{ color: 'var(--danger)' }}>Error loading comparison values.</span>;
    }
  };

  // Guard access on Client-side
  if (user?.role !== 'ADMIN') {
    return (
      <div className="page-wrapper animate-fade-in">
        <button onClick={() => navigate('/')} className="back-btn">
          <ArrowLeft size={16} />
          Back to Dashboard
        </button>
        <div style={{ padding: '3rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: '12px', textAlign: 'center' }}>
          <ShieldAlert size={64} className="text-danger" style={{ margin: '0 auto 1.5rem', color: 'var(--danger)' }} />
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>Access Restricted</h2>
          <p style={{ color: 'var(--text-secondary)' }}>You do not have administrative permissions to view this control board.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-wrapper animate-fade-in" style={{ padding: '1.75rem 2rem 3.5rem 2rem' }}>
      <button 
        onClick={() => navigate('/')} 
        className="back-btn"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.45rem',
          padding: '0.5rem 1.25rem',
          borderRadius: '9999px',
          border: '1px solid rgba(226, 232, 240, 0.8)',
          backgroundColor: '#ffffff',
          color: '#0f172a',
          fontSize: '0.84rem',
          fontWeight: 600,
          cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
          transition: 'all 0.15s ease',
          marginBottom: '1.25rem'
        }}
      >
        <ArrowLeft size={15} style={{ color: '#007aff' }} />
        <span>Back to Dashboard</span>
      </button>

      <div className="page-header" style={{ marginBottom: '1.75rem' }}>
        <div>
          <h1 className="page-title" style={{ fontSize: '1.9rem', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.03em', margin: 0 }}>
            Admin Management Panel
          </h1>
          <p className="page-subtitle" style={{ color: '#64748B', fontSize: '0.9rem', margin: '0.35rem 0 0 0', fontWeight: 500 }}>
            Configure system users, assign role-based access control, and manage billing change requests.
          </p>
        </div>
      </div>

      {userError && (
        <div className="login-error" style={{ marginBottom: '1.5rem', borderRadius: '16px' }}>
          {userError}
        </div>
      )}
      
      {userSuccess && (
        <div style={{ padding: '0.75rem 1.25rem', backgroundColor: '#ECFDF5', color: '#059669', borderRadius: '9999px', border: '1px solid #A7F3D0', fontSize: '0.85rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>
          <CheckCircle2 size={16} />
          <span>{userSuccess}</span>
        </div>
      )}

      {/* Tabs Selector (Apple Segmented Pill Slider) */}
      <div style={{ 
        display: 'inline-flex', 
        alignItems: 'center',
        gap: '4px', 
        backgroundColor: '#F1F5F9',
        padding: '4px',
        borderRadius: '9999px',
        border: '1px solid rgba(226, 232, 240, 0.8)',
        marginBottom: '2rem',
        overflowX: 'auto',
        maxWidth: '100%'
      }}>
        <button 
          style={{ 
            padding: '0.55rem 1.25rem', 
            background: activeTab === 'staging' ? '#FFFFFF' : 'transparent', 
            border: 'none', 
            borderRadius: '9999px',
            color: activeTab === 'staging' ? '#007AFF' : '#64748B',
            fontWeight: activeTab === 'staging' ? 700 : 500,
            boxShadow: activeTab === 'staging' ? '0 1px 4px rgba(15, 23, 42, 0.08)' : 'none',
            cursor: 'pointer',
            fontSize: '0.86rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
          onClick={() => {
            setActiveTab('staging');
            setUserError(null);
            setUserSuccess(null);
          }}
        >
          <FileSpreadsheet size={16} />
          Excel Staging Review
        </button>

        <button 
          style={{ 
            padding: '0.55rem 1.25rem', 
            background: activeTab === 'approvals' ? '#FFFFFF' : 'transparent', 
            border: 'none', 
            borderRadius: '9999px',
            color: activeTab === 'approvals' ? '#007AFF' : '#64748B',
            fontWeight: activeTab === 'approvals' ? 700 : 500,
            boxShadow: activeTab === 'approvals' ? '0 1px 4px rgba(15, 23, 42, 0.08)' : 'none',
            cursor: 'pointer',
            fontSize: '0.86rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
          onClick={() => {
            setActiveTab('approvals');
            setUserError(null);
            setUserSuccess(null);
          }}
        >
          <FileCheck2 size={16} />
          Approval Center
        </button>
        
        <button 
          style={{ 
            padding: '0.55rem 1.25rem', 
            background: activeTab === 'users' ? '#FFFFFF' : 'transparent', 
            border: 'none', 
            borderRadius: '9999px',
            color: activeTab === 'users' ? '#007AFF' : '#64748B',
            fontWeight: activeTab === 'users' ? 700 : 500,
            boxShadow: activeTab === 'users' ? '0 1px 4px rgba(15, 23, 42, 0.08)' : 'none',
            cursor: 'pointer',
            fontSize: '0.86rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
          onClick={() => {
            setActiveTab('users');
            setUserError(null);
            setUserSuccess(null);
          }}
        >
          <Users size={16} />
          User Management
        </button>
        
        <button 
          style={{ 
            padding: '0.55rem 1.25rem', 
            background: activeTab === 'logs' ? '#FFFFFF' : 'transparent', 
            border: 'none', 
            borderRadius: '9999px',
            color: activeTab === 'logs' ? '#007AFF' : '#64748B',
            fontWeight: activeTab === 'logs' ? 700 : 500,
            boxShadow: activeTab === 'logs' ? '0 1px 4px rgba(15, 23, 42, 0.08)' : 'none',
            cursor: 'pointer',
            fontSize: '0.86rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
          onClick={() => {
            setActiveTab('logs');
            setUserError(null);
            setUserSuccess(null);
          }}
        >
          <ListTodo size={16} />
          Security Audit Logs
        </button>
      </div>

      {/* Excel Staging Review Tab */}
      {activeTab === 'staging' && (
        <StagingReview 
          authFetch={authFetch} 
          onConfirmAction={setConfirmModal} 
        />
      )}

      {/* Approvals Center Tab */}
      {activeTab === 'approvals' && (
        <div className="card" style={{ borderRadius: '24px', padding: '1.75rem', border: '1px solid rgba(226, 232, 240, 0.75)', boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}>
          <div className="panel-header">
            <h2 className="panel-title">Pending System Modifications</h2>
          </div>

          <div className="table-container">
            {approvalsLoading ? (
              <table className="custom-table" style={{ opacity: 0.8 }}>
                <thead>
                  <tr>
                    <th>Requested Time</th>
                    <th>Requested By</th>
                    <th>Modification Type</th>
                    <th>Target account</th>
                    <th>Division / Billing month</th>
                    <th>Details Comparison</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {[...Array(3)].map((_, i) => (
                    <tr key={i}>
                      <td><div className="skeleton" style={{ height: '16px', width: '120px' }}></div></td>
                      <td><div className="skeleton" style={{ height: '16px', width: '80px' }}></div></td>
                      <td><div className="skeleton" style={{ height: '22px', width: '100px', borderRadius: '4px' }}></div></td>
                      <td><div className="skeleton" style={{ height: '16px', width: '90px' }}></div></td>
                      <td><div className="skeleton" style={{ height: '16px', width: '110px' }}></div></td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem', border: '1px solid var(--border-color)', borderRadius: '8px' }}>
                          <div className="skeleton" style={{ height: '14px', width: '100%' }}></div>
                          <div className="skeleton" style={{ height: '14px', width: '70%' }}></div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                          <div className="skeleton" style={{ height: '28px', width: '70px', borderRadius: '4px' }}></div>
                          <div className="skeleton" style={{ height: '28px', width: '70px', borderRadius: '4px' }}></div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : approvalsError ? (
              <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--danger)' }}>{approvalsError}</div>
            ) : approvalsList.length === 0 ? (
              <div style={{ padding: '2.5rem 0', textAlign: 'center', color: 'var(--text-muted)' }}>
                No pending approval requests. System data is currently synchronized.
              </div>
            ) : (
              <table className="custom-table">
                <thead>
                  <tr>
                    <th>Requested Time</th>
                    <th>Requested By</th>
                    <th>Modification Type</th>
                    <th>Target account</th>
                    <th>Division / Billing month</th>
                    <th>Details Comparison</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {approvalsList.map((req) => (
                    <tr key={req.requestId} style={{ verticalAlign: 'top' }}>
                      <td style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
                        {new Date(req.createdAt).toLocaleString('en-LK')}
                      </td>
                      <td style={{ fontWeight: 600 }}>{req.changedBy}</td>
                      <td>
                        <span className={`badge ${
                          req.entityType === 'MONTHLY_DIRECTORY' ? 'danger' :
                          req.entityType === 'CUSTOMER' ? 'info' : 'warning'
                        }`}>
                          {
                            req.entityType === 'MONTHLY_DIRECTORY' ? 'Monthly Directory' :
                            req.entityType === 'CUSTOMER' ? 'Customer Profile' : 'Billing Record'
                          }
                        </span>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.25rem', textTransform: 'uppercase', fontWeight: 'bold' }}>
                          {req.actionType || 'UPDATE'}
                        </div>
                      </td>
                      <td style={{ fontWeight: 600, color: 'var(--primary)' }}>
                        {req.accountNo}
                      </td>
                      <td style={{ fontSize: '0.82rem' }}>{req.division || '—'}<br />{req.billingMonth || '—'}</td>
                      <td style={{ width: '40%' }}>
                        {renderCompareValues(req.oldValues, req.newValues, req.actionType, req.entityType)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                          <button 
                            style={{ padding: '0.45rem 0.95rem', fontSize: '0.78rem', fontWeight: 700, backgroundColor: '#34C759', color: '#FFFFFF', border: 'none', borderRadius: '9999px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', boxShadow: '0 2px 8px rgba(52, 199, 89, 0.25)' }}
                            onClick={() => handleApprove(req.requestId)}
                          >
                            <ThumbsUp size={12} />
                            Approve
                          </button>
                          <button 
                            style={{ padding: '0.45rem 0.95rem', fontSize: '0.78rem', fontWeight: 700, width: 'auto', backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA', borderRadius: '9999px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                            onClick={() => handleReject(req.requestId)}
                          >
                            <ThumbsDown size={12} />
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Users Management Tab */}
      {activeTab === 'users' && (
        <div className="dashboard-grid">
          {/* User List */}
          <div className="card" style={{ borderRadius: '24px', padding: '1.75rem', border: '1px solid rgba(226, 232, 240, 0.75)', boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}>
            <div className="panel-header">
              <h2 className="panel-title">System User Directory</h2>
            </div>
            
            <div className="table-container">
              {userLoading ? (
                <table className="custom-table" style={{ opacity: 0.8 }}>
                  <thead>
                    <tr>
                      <th>Username</th>
                      <th>System Role</th>
                      <th>Registered</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...Array(4)].map((_, i) => (
                      <tr key={i}>
                        <td><div className="skeleton" style={{ height: '16px', width: '100px' }}></div></td>
                        <td><div className="skeleton" style={{ height: '24px', width: '70px', borderRadius: '4px' }}></div></td>
                        <td><div className="skeleton" style={{ height: '16px', width: '120px' }}></div></td>
                        <td style={{ textAlign: 'right' }}><div className="skeleton" style={{ height: '28px', width: '70px', borderRadius: '4px', marginLeft: 'auto' }}></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="custom-table">
                  <thead>
                    <tr>
                      <th>Username</th>
                      <th>System Role</th>
                      <th>Registered</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersList.map((u) => (
                      <tr key={u.id}>
                        <td style={{ fontWeight: 600 }}>{u.username}</td>
                        <td>
                          <span className={`badge ${
                            u.role === 'ADMIN' ? 'danger' : 
                            u.role === 'OFFICER' ? 'info' : 'success'
                          }`}>
                            {u.role.replaceAll('_', ' ')}
                          </span>
                        </td>
                        <td style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                          {new Date(u.createdAt).toLocaleDateString('en-LK')}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button 
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', width: 'auto', padding: '0.42rem 0.95rem', fontSize: '0.78rem', fontWeight: 700, borderRadius: '9999px', backgroundColor: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA', cursor: u.username === user?.username ? 'not-allowed' : 'pointer', opacity: u.username === user?.username ? 0.5 : 1 }}
                            onClick={() => handleDeleteUser(u.id, u.username)}
                            disabled={u.username === user?.username}
                          >
                            <Trash2 size={12} />
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Create User Form */}
          <div className="card" style={{ borderRadius: '24px', padding: '1.75rem', border: '1px solid rgba(226, 232, 240, 0.75)', boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}>
            <div className="panel-header" style={{ borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem', marginBottom: '1.25rem' }}>
              <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)', fontWeight: 700 }}>
                <UserPlus size={20} color="#007AFF" />
                Add System User
              </h2>
            </div>

            <form onSubmit={handleAddUser} className="login-form">
              <div className="form-group" style={{ marginBottom: '1.1rem' }}>
                <label className="neon-label">Username</label>
                <input 
                  type="text" 
                  className="neon-input" 
                  placeholder="Enter username (or account no for Customers)" 
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  style={{ width: '100%', height: 44, padding: '0 14px' }}
                  required 
                />
              </div>

              <div className="form-group" style={{ marginBottom: '1.1rem' }}>
                <label className="neon-label">Password</label>
                <div className="input-group" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <Lock className="input-icon" size={17} style={{ position: 'absolute', left: 14, color: '#007AFF', pointerEvents: 'none' }} />
                  <input 
                    type={showNewPassword ? "text" : "password"} 
                    className="neon-input" 
                    placeholder="Enter password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{ width: '100%', height: 44, paddingLeft: 42, paddingRight: 44 }}
                    required 
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                    tabIndex={-1}
                    style={{ position: 'absolute', right: 12, background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
                  >
                    {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                <label className="neon-label">Assign Role</label>
                <select 
                  className="neon-input" 
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  style={{ width: '100%', height: 44, padding: '0 14px', appearance: 'auto' }}
                >
                  <option value="USER">Customer (Self Service Portal)</option>
                  <option value="DATA_ENTRY_CLERK">Data Entry Clerk</option>
                  <option value="COMMERCIAL_OFFICER">Commercial Officer</option>
                  <option value="OFFICER">CEB Officer</option>
                  <option value="ADMIN">System Administrator</option>
                </select>
              </div>

              <button 
                type="submit" 
                style={{ width: '100%', height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', fontSize: '0.88rem', fontWeight: 700, borderRadius: '9999px', border: 'none', backgroundColor: '#007AFF', color: '#FFFFFF', cursor: 'pointer', boxShadow: '0 4px 14px rgba(0, 122, 255, 0.25)' }}
              >
                <UserPlus size={16} /> Register User Account
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Security Audit Logs Tab */}
      {activeTab === 'logs' && (
        <div className="card" style={{ borderRadius: '24px', padding: '1.75rem', border: '1px solid rgba(226, 232, 240, 0.75)', boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}>
          <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Clock size={18} className="text-primary" />
              Traceability Trail
              {auditLogs.length > 0 && (
                <span style={{ fontSize: '0.75rem', fontWeight: 700, padding: '0.2rem 0.65rem', borderRadius: '9999px', background: '#F1F5F9', color: '#475569' }}>
                  {auditLogs.length} events
                </span>
              )}
            </h2>
            <button
              onClick={() => fetchLogs(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.8rem',
                fontWeight: 600,
                padding: '0.45rem 1rem',
                borderRadius: '9999px',
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                cursor: 'pointer',
                color: '#0F172A',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
              }}
              title="Refresh audit logs"
            >
              <RefreshCw size={13} className={logsLoading ? 'spin' : ''} style={{ color: '#007AFF' }} />
              Refresh
            </button>
          </div>

          <div style={{ maxHeight: '600px', overflowY: 'auto' }}>
            {logsLoading && auditLogs.length === 0 ? (
              <div className="timeline" style={{ padding: '1rem', opacity: 0.8 }}>
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="timeline-item">
                    <div className="timeline-dot skeleton" style={{ width: '12px', height: '12px', borderRadius: '50%' }}></div>
                    <div className="timeline-content">
                      <div className="timeline-meta" style={{ display: 'flex', gap: '1rem', marginBottom: '0.5rem' }}>
                        <div className="skeleton" style={{ height: '16px', width: '120px' }}></div>
                        <div className="skeleton" style={{ height: '16px', width: '140px' }}></div>
                      </div>
                      <div className="skeleton" style={{ height: '14px', width: '180px', marginBottom: '0.5rem' }}></div>
                      <div className="skeleton" style={{ height: '14px', width: '100%' }}></div>
                    </div>
                  </div>
                ))}
              </div>
            ) : auditLogs.length === 0 ? (
              <div style={{ padding: '3rem 0', textAlignment: 'center', color: 'var(--text-muted)' }}>No audit logs found.</div>
            ) : (
              <div className="timeline" style={{ padding: '1rem' }}>
                {auditLogs.slice(0, visibleLogsCount).map((log) => (
                  <div key={log.id} className="timeline-item">
                    <div className={`timeline-dot ${
                      log.action.includes('FAILED') || log.action.includes('DELETE') || log.action.includes('REJECT') ? 'danger' :
                      log.action.includes('UPDATE') || log.action.includes('REQUEST') ? 'warning' : 'success'
                    }`}></div>
                    <div className="timeline-content">
                      <div className="timeline-meta">
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)', textTransform: 'uppercase', fontSize: '0.85rem' }}>
                          {log.action.replaceAll('_', ' ')}
                        </span>
                        <span>{new Date(log.timestamp).toLocaleString('en-LK')}</span>
                      </div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        Performed by: <strong style={{ color: 'var(--primary)' }}>{log.performedBy}</strong>
                      </div>
                      <p className="timeline-desc" style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
                        {log.details}
                      </p>
                    </div>
                  </div>
                ))}

                {auditLogs.length > visibleLogsCount && (
                  <div style={{ textAlign: 'center', padding: '1rem 0' }}>
                    <button
                      onClick={() => setVisibleLogsCount(prev => prev + 50)}
                      style={{
                        padding: '0.55rem 1.4rem',
                        fontSize: '0.84rem',
                        fontWeight: 600,
                        borderRadius: '9999px',
                        background: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        cursor: 'pointer',
                        color: '#0F172A',
                        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)'
                      }}
                    >
                      Load More Events ({auditLogs.length - visibleLogsCount} remaining)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Custom Dialog Modal */}
      {confirmModal.isOpen && (
        <div className="modal-overlay" style={{ background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(8px)' }}>
          <div className="modal-container" style={{ borderRadius: '24px', border: '1px solid rgba(226, 232, 240, 0.8)', boxShadow: '0 25px 60px -15px rgba(15, 23, 42, 0.22)', padding: '2rem' }}>
            <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0.75rem',
                borderRadius: '50%',
                backgroundColor: 
                  confirmModal.type === 'danger' ? 'rgba(239, 68, 68, 0.15)' :
                  confirmModal.type === 'success' ? 'rgba(16, 185, 129, 0.15)' :
                  confirmModal.type === 'warning' ? 'rgba(245, 158, 11, 0.15)' :
                  'rgba(59, 130, 246, 0.15)',
                color: 
                  confirmModal.type === 'danger' ? 'var(--danger)' :
                  confirmModal.type === 'success' ? 'var(--success)' :
                  confirmModal.type === 'warning' ? 'var(--warning)' :
                  'var(--primary)'
              }}>
                {confirmModal.type === 'danger' && <ShieldAlert size={28} />}
                {confirmModal.type === 'success' && <CheckCircle2 size={28} />}
                {confirmModal.type === 'warning' && <AlertCircle size={28} />}
                {confirmModal.type === 'info' && <AlertCircle size={28} />}
              </div>
              <div style={{ flex: 1 }}>
                <h3 style={{
                  fontSize: '1.2rem',
                  fontWeight: 800,
                  color: '#0F172A',
                  marginBottom: '0.45rem',
                  fontFamily: 'var(--font-family)'
                }}>{confirmModal.title}</h3>
                <p style={{
                  fontSize: '0.9rem',
                  color: '#475569',
                  lineHeight: '1.55',
                  fontFamily: 'var(--font-family)'
                }}>{confirmModal.message}</p>
              </div>
            </div>

            <div style={{
              display: 'flex',
              gap: '0.75rem',
              justifyContent: 'flex-end',
              marginTop: '0.5rem'
            }}>
              {!confirmModal.isAlertOnly && (
                <button
                  style={{
                    margin: 0,
                    width: 'auto',
                    padding: '0.6rem 1.35rem',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    borderRadius: '9999px',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    color: '#475569',
                    cursor: 'pointer'
                  }}
                  onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                >
                  Cancel
                </button>
              )}
              <button
                style={{
                  margin: 0,
                  width: 'auto',
                  padding: '0.6rem 1.5rem',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  borderRadius: '9999px',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  backgroundColor: 
                    confirmModal.type === 'danger' ? '#FF3B30' :
                    confirmModal.type === 'success' ? '#34C759' :
                    confirmModal.type === 'warning' ? '#FF9500' :
                    '#007AFF',
                  boxShadow:
                    confirmModal.type === 'danger' ? '0 4px 14px rgba(255, 59, 48, 0.25)' :
                    confirmModal.type === 'success' ? '0 4px 14px rgba(52, 199, 89, 0.25)' :
                    confirmModal.type === 'warning' ? '0 4px 14px rgba(255, 149, 0, 0.25)' :
                    '0 4px 14px rgba(0, 122, 255, 0.25)'
                }}
                onClick={() => {
                  if (confirmModal.onConfirm) {
                    confirmModal.onConfirm();
                  }
                  setConfirmModal(prev => ({ ...prev, isOpen: false }));
                }}
              >
                {confirmModal.isAlertOnly ? 'OK' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Admin;
