import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Users, 
  FileSpreadsheet, 
  ShieldCheck, 
  CreditCard, 
  BarChart3, 
  LogOut, 
  PanelLeftClose, 
  PanelLeftOpen
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import edlLogo from '../assets/edl_logo.jpg';

const Sidebar = () => {
  const { user, logout } = useAuth();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const location = useLocation();

  if (!user) return null;

  const getRoleLabel = (role) => {
    switch(role) {
      case 'ADMIN':   return 'Administrator';
      case 'OFFICER': return 'Billing Officer';
      case 'USER':    return 'Solar Customer';
      case 'VIEWER':  return 'Viewer';
      default:        return role;
    }
  };

  const toggleCollapse = () => setIsCollapsed(prev => !prev);

  /* ─── Nav Item Component ─── */
  const NavItem = ({ to, icon: Icon, label, exact, color = '#007AFF' }) => {
    const isActive = exact ? location.pathname === to : location.pathname.startsWith(to);
    return (
      <li className="sidebar-menu-item">
        <NavLink
          to={to}
          className={`sidebar-item-link ${isActive ? 'active' : ''}`}
          title={label}
          end={exact}
          style={isActive ? { '--item-accent': color, '--item-accent-glow': `${color}40` } : {}}
        >
          <div className="sidebar-icon-circle">
            <Icon size={18} className="sidebar-icon" />
          </div>
          {!isCollapsed && <span className="sidebar-label">{label}</span>}
        </NavLink>
      </li>
    );
  };

  return (
    <aside className={`sidebar ${isCollapsed ? 'collapsed' : ''}`}>

      {/* ── Branding Header ── */}
      <div className="sidebar-header">
        <div className="sidebar-brand-wrapper">
          <div className="sidebar-logo-box">
            <img src={edlLogo} alt="EDL Logo" className="sidebar-logo-img" />
          </div>
          {!isCollapsed && (
            <div className="sidebar-brand-text">
              <span className="sidebar-brand-title">EDL</span>
              <span className="sidebar-brand-subtitle">Smart Solar Dashboard</span>
            </div>
          )}
        </div>

        <button
          type="button"
          className="sidebar-collapse-btn"
          onClick={toggleCollapse}
          title={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          aria-label={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          {isCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
      </div>

      {/* ── Navigation ── */}
      <div className="sidebar-content">

        {/* GENERAL */}
        <div className="sidebar-group">
          {!isCollapsed && <div className="sidebar-group-header">General</div>}
          {isCollapsed && <div className="sidebar-group-divider" />}
          <ul className="sidebar-menu">
            <NavItem to="/" icon={LayoutDashboard} label="Dashboard" exact color="#007AFF" />

            {user.role !== 'USER' && (
              <>
                <NavItem to="/customers" icon={Users} label="Customer Directory" color="#5856D6" />
                <NavItem to="/monthly-directory" icon={FileSpreadsheet} label="Monthly Billing" color="#FF9500" />
              </>
            )}
          </ul>
        </div>

        {/* OPERATIONS */}
        {user.role !== 'USER' && (
          <div className="sidebar-group">
            {!isCollapsed && <div className="sidebar-group-header">Operations</div>}
            {isCollapsed && <div className="sidebar-group-divider" />}
            <ul className="sidebar-menu">
              {user.role === 'ADMIN' && (
                <NavItem to="/admin" icon={ShieldCheck} label="Import Approvals" color="#34C759" />
              )}
              <NavItem to="/payments" icon={CreditCard} label="Payment Control" color="#007AFF" />
            </ul>
          </div>
        )}

        {/* ANALYTICS */}
        {user.role !== 'USER' && (
          <div className="sidebar-group">
            {!isCollapsed && <div className="sidebar-group-header">Analytics</div>}
            {isCollapsed && <div className="sidebar-group-divider" />}
            <ul className="sidebar-menu">
              <NavItem to="/reports" icon={BarChart3} label="Reports" color="#AF52DE" />
            </ul>
          </div>
        )}
      </div>

      {/* ── User Profile & Logout ── */}
      <div className="sidebar-footer">
        <div className="user-profile-widget" title={`${user.username} (${getRoleLabel(user.role)})`}>
          <div className="user-avatar">
            {user.username.substring(0, 2).toUpperCase()}
          </div>
          {!isCollapsed && (
            <div className="user-info">
              <span className="user-name">{user.username}</span>
              <span className="user-role-badge">{getRoleLabel(user.role)}</span>
            </div>
          )}
        </div>

        <button className="btn-logout" onClick={logout} title="Logout">
          <div className="logout-icon-box">
            <LogOut size={16} />
          </div>
          {!isCollapsed && <span>Logout</span>}
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
