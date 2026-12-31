import React, { useState, useEffect, useMemo, useRef, useId } from 'react';
import {
  getDateRangeFromPreset,
  isDateInRange,
  isSpanInRange,
  exportReportExcel,
  exportReportPdf
} from './utils/reportExport';
import {
  downloadTaskBulkTemplate,
  parseTaskUploadFile
} from './utils/excelTasks';
import {
  analyzeReportsAndAnswer,
  speakVoiceReply,
  stopVoiceReply,
  startVoiceCapture,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported
} from './utils/reportAiAssistant';

// ============================================================================
// ERROR BOUNDARY FOR SAFE RUNTIME RECOVERY
// ============================================================================
class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    let rawMsg = 'Unexpected rendering error';
    if (typeof error === 'string') {
      rawMsg = error;
    } else if (error && typeof error.message === 'string') {
      rawMsg = error.message;
    } else if (error && error.message && typeof error.message === 'object') {
      rawMsg = 'A rendering child error occurred';
    }
    return {
      hasError: true,
      message: String(rawMsg)
    };
  }

  componentDidCatch(error, info) {
    console.warn('TaskFlow ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const displayMessage =
        typeof this.state.message === 'string'
          ? this.state.message
          : 'Unexpected rendering error';
      return (
        <div className="min-h-screen bg-slate-100 text-slate-900 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="text-sm font-extrabold text-rose-600">Application Recovery Notice</div>
            <p className="text-xs text-slate-600">{String(displayMessage)}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// 1. STORAGE KEYS, COLOR PALETTES & SEED DATA
// ============================================================================
const STORAGE_KEYS = {
  COMPANY: 'tf_company_v6',
  DEPARTMENTS: 'tf_departments_v6',
  DOMAINS: 'tf_domains_v6',
  CLIENTS: 'tf_clients_v6',
  EMPLOYEES: 'tf_employees_v6',
  PROJECTS: 'tf_projects_v6',
  TASKS: 'tf_tasks_v6',
  EMERGENCY_TASKS: 'tf_emergency_tasks_v6',
  USERS: 'tf_users_v6',
  SERIALS: 'tf_serials_v6',
  NOTIFICATIONS: 'tf_notifications_v6',
  ACTIVITY_LOGS: 'tf_activity_logs_v6',
  RESCHEDULE_LOGS: 'tf_reschedule_logs_v6',
  PASSWORD_CHANGE_LOGS: 'tf_password_change_logs_v6',
  AUTH_SESSION: 'tf_auth_session_v6',
  ACTIVE_TAB: 'tf_active_tab_v6',
  ACTIVE_REPORT: 'tf_active_report_v6',
  SNAPSHOT: 'tf_master_snapshot_v6'
};

// One-time cache reset so all clients pick up the imported Master Data cleanly
try {
  if (typeof window !== 'undefined' && window.localStorage && !window.localStorage.getItem('tf_imported_master_v6')) {
    Object.keys(window.localStorage)
      .filter((k) => k.startsWith('tf_') && k !== 'tf_workspace_prefs_v4' && k !== 'tf_bot_scale_v4')
      .forEach((k) => window.localStorage.removeItem(k));
    window.localStorage.setItem('tf_imported_master_v6', '1');
  }
} catch {}

const COLOR_PALETTES = [
  {
    id: 'indigo-teal',
    name: 'Indigo Teal',
    primary: '#4f46e5',
    secondary: '#0d9488',
    soft: '#eef2ff',
    border: '#c7d2fe'
  },
  {
    id: 'sunset-amber',
    name: 'Sunset Amber',
    primary: '#ea580c',
    secondary: '#d97706',
    soft: '#fff7ed',
    border: '#fed7aa'
  },
  {
    id: 'emerald-cyan',
    name: 'Emerald Cyan',
    primary: '#059669',
    secondary: '#0891b2',
    soft: '#ecfdf5',
    border: '#a7f3d0'
  },
  {
    id: 'rose-violet',
    name: 'Rose Violet',
    primary: '#e11d48',
    secondary: '#7c3aed',
    soft: '#fff1f2',
    border: '#fecdd3'
  }
];

const DEFAULT_COMPANY = {
  name: 'Techconz Nexora Private Limited',
  tagline: 'www.techconzs.com • Coimbatore, Tamil Nadu',
  gstin: 'AX001',
  email: 'info@techconzs.com',
  phone: '9940005469',
  address: 'Rathinam Techzone, Near Rathinam Grand Hall, Eachanari, Coimbatore, Tamil Nadu, India - 641021',
  logoDataUrl: ''
};

const DEFAULT_DEPARTMENTS = [
  { id: 'DEPT001', name: 'ADMIN', head: 'VEERAMANI K', status: 'Active' },
  { id: 'DEPT002', name: 'WEB DEVELOPMENT', head: 'BALAMURUGAN S', status: 'Active' },
  { id: 'DEPT003', name: 'MOBILE APPLICATION', head: 'Yogesh', status: 'Active' },
  { id: 'DEPT004', name: 'ERP', head: 'BALAMURUGAN S', status: 'Active' },
  { id: 'DEPT005', name: 'SALES MARKETING', head: 'VEERAMANI K', status: 'Active' },
  { id: 'DEPT006', name: 'FINANCE', head: 'VEERAMANI K', status: 'Active' },
  { id: 'DEPT007', name: 'DevOps', head: 'GOPAL GRV', status: 'Active' }
];

const DEFAULT_DOMAINS = [
  { id: 'DOM001', name: 'MOBILE APP', status: 'Active' },
  { id: 'DOM002', name: 'WEB APP', status: 'Active' },
  { id: 'DOM003', name: 'SAP', status: 'Active' }
];

const COUNTRIES_LIST = [
  'India', 'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua and Barbuda', 'Argentina', 'Armenia',
  'Australia', 'Austria', 'Azerbaijan', 'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium',
  'Belize', 'Benin', 'Bhutan', 'Bolivia', 'Bosnia and Herzegovina', 'Botswana', 'Brazil', 'Brunei', 'Bulgaria',
  'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cambodia', 'Cameroon', 'Canada', 'Central African Republic', 'Chad',
  'Chile', 'China', 'Colombia', 'Comoros', 'Congo', 'Costa Rica', 'Croatia', 'Cuba', 'Cyprus', 'Czech Republic',
  'Denmark', 'Djibouti', 'Dominica', 'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea',
  'Eritrea', 'Estonia', 'Eswatini', 'Ethiopia', 'Fiji', 'Finland', 'France', 'Gabon', 'Gambia', 'Georgia',
  'Germany', 'Ghana', 'Greece', 'Grenada', 'Guatemala', 'Guinea', 'Guinea-Bissau', 'Guyana', 'Haiti', 'Honduras',
  'Hungary', 'Iceland', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Jamaica', 'Japan', 'Jordan',
  'Kazakhstan', 'Kenya', 'Kiribati', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Lesotho', 'Liberia',
  'Libya', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali',
  'Malta', 'Marshall Islands', 'Mauritania', 'Mauritius', 'Mexico', 'Micronesia', 'Moldova', 'Monaco', 'Mongolia',
  'Montenegro', 'Morocco', 'Mozambique', 'Myanmar', 'Namibia', 'Nauru', 'Nepal', 'Netherlands', 'New Zealand',
  'Nicaragua', 'Niger', 'Nigeria', 'North Korea', 'North Macedonia', 'Norway', 'Oman', 'Pakistan', 'Palau',
  'Palestine', 'Panama', 'Papua New Guinea', 'Paraguay', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Qatar',
  'Romania', 'Russia', 'Rwanda', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines',
  'Samoa', 'San Marino', 'Sao Tome and Principe', 'Saudi Arabia', 'Senegal', 'Serbia', 'Seychelles',
  'Sierra Leone', 'Singapore', 'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa', 'South Korea',
  'South Sudan', 'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Sweden', 'Switzerland', 'Syria', 'Taiwan',
  'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo', 'Tonga', 'Trinidad and Tobago', 'Tunisia',
  'Turkey', 'Turkmenistan', 'Tuvalu', 'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States',
  'Uruguay', 'Uzbekistan', 'Vanuatu', 'Vatican City', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe'
];

const DEFAULT_CLIENTS = [
  { id: 'CLI001', name: 'V-Tork Controls', contactPerson: 'VP', phone: '7598718922', email: 'sales@vtorkcontrols.com', gstin: 'TXSMP001', city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', website: 'http://vtorkcontrols.com', status: 'Active' },
  { id: 'CLI002', name: 'Energy Fitness and Sports', contactPerson: 'a', phone: '9655205377', email: 'info@energyfitness.com', gstin: '', city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', website: 'https://www.energyfitness.in', status: 'Active' },
  { id: 'CLI003', name: 'Chennai Hitech Engineering (P) Ltd', contactPerson: 'a', phone: '8838622330', email: 'skr@chennaihitech.com', gstin: '', city: 'Chennai', state: 'Tamil Nadu', country: 'India', website: 'https://www.chennaihitech.com', status: 'Active' },
  { id: 'CLI004', name: 'Kemach Equipments Pvt Ltd', contactPerson: 'a', phone: '9778412529', email: 'info@kemach.in', gstin: '', city: 'Ernakulam', state: 'Kerala', country: 'India', website: 'https://www.kemachequipments.com', status: 'Active' },
  { id: 'CLI005', name: 'Haima Services Trading and Cont.', contactPerson: 'Mani', phone: '9003723111', email: 'hscserv@omantel.net.om', gstin: '', city: 'Muscut', state: 'Muscut', country: 'Oman', website: 'https://haimaservices.com', status: 'Active' },
  { id: 'CLI006', name: 'Mazain Sohar Trading Company LLC', contactPerson: 'a', phone: '9689548842', email: 'info@mazainsohar.com', gstin: '', city: 'Sohar', state: 'Sohar', country: 'Oman', website: 'https://mazaintrading.com', status: 'Active' },
  { id: 'CLI007', name: 'Dar al Obaidani', contactPerson: 'Mani', phone: '7991314912', email: 'info@alobaidani.com', gstin: '', city: 'Azaiba', state: 'Azaiba', country: 'Oman', website: 'www.alobaidhani.com', status: 'Active' },
  { id: 'CLI008', name: 'Fabrication test company', contactPerson: 'test', phone: '9043193521', email: 'info@techconzs.com', gstin: '12345', city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', website: 'www.techconzs.com', status: 'Active' },
  { id: 'CLI009', name: 'Techconzs Nexora Pvt Ltd', contactPerson: 'Bala', phone: '9003723111', email: 'bala@techconzs.com', gstin: '', city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', website: 'https://techconzs.com/', status: 'Active' },
  { id: 'CLI010', name: 'Nikavi', contactPerson: 'Bharath', phone: '9047225000', email: 'info@nikavi.in', gstin: '', city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', website: 'https://nikavi.in/', status: 'Active' },
  { id: 'CLI011', name: 'CTC PRAEZISION TOOLS', contactPerson: 'Pradeep', phone: '1234567890', email: 'pradeep@techconzs.com', gstin: '', city: 'Bengaluru', state: 'Karnataka', country: 'India', website: 'https://thectcgroup.in/', status: 'Active' },
  { id: 'CLI012', name: 'Kayal', contactPerson: 'kayal', phone: '8888888888', email: 'kayalfood@gmail.com', gstin: '', city: 'Madurai', state: 'Tamil Nadu', country: 'India', website: 'nil', status: 'Active' },
  { id: 'CLI013', name: 'Shaleem Petroleum', contactPerson: 'Anand', phone: '9682411731', email: 'info@shaleem.co', gstin: '', city: 'Ghala', state: 'Muscut', country: 'Oman', website: 'https://shaleem.co/', status: 'Active' }
];

const DEFAULT_EMPLOYEES = [
  { id: 'EMPC001', code: 'EMPC001', name: 'System Admin', designation: 'Development IT', department: 'ADMIN', email: 'admin@techconz.com', phone: '', branch: 'COIMBATORE', city: '', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC002', code: 'EMPC002', name: 'VEERAMANI K', designation: 'Manager', department: 'ADMIN', email: 'veeramani@techconz.com', phone: '9043193521', branch: 'COIMBATORE', city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC004', code: 'EMPC004', name: 'BALAMURUGAN S', designation: 'Team Leader', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', email: 'bala@techconz.com', phone: '9876543210', branch: 'COIMBATORE', city: 'Rasipuram', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC014', code: 'EMPC014', name: 'Yogesh', designation: 'Team Leader', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', email: 'yogesh@techconz.com', phone: '9524818552', branch: 'COIMBATORE', city: 'COIMBATORE', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC003', code: 'EMPC003', name: 'YOGA SUNDER S', designation: 'Software Engineer', department: 'WEB DEVELOPMENT', managerId: 'EMPC004', managerName: 'BALAMURUGAN S', email: 'yogasunder@techconzs.com', phone: '1234567890', branch: 'COIMBATORE', city: 'Coimbatore', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC005', code: 'EMPC005', name: 'CHELLA PANDI R', designation: 'Software Engineer', department: 'WEB DEVELOPMENT', managerId: 'EMPC004', managerName: 'BALAMURUGAN S', email: 'chellapandi@techconz.com', phone: '6380010967', branch: 'COIMBATORE', city: 'coimbatore', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC007', code: 'EMPC007', name: 'THIYAGU S', designation: 'Fullstack Software Developer', department: 'WEB DEVELOPMENT', managerId: 'EMPC004', managerName: 'BALAMURUGAN S', email: 'thiyagu@techconz.com', phone: '', branch: 'COIMBATORE', city: '', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC008', code: 'EMPC008', name: 'GOPAL GRV', designation: 'DevOps Associate', department: 'DevOps', managerId: 'EMPC002', managerName: 'VEERAMANI K', email: 'gopal@techconz.com', phone: '', branch: 'COIMBATORE', city: '', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC009', code: 'EMPC009', name: 'VISHWARAM J', designation: 'Associate Software Engineer', department: 'WEB DEVELOPMENT', managerId: 'EMPC014', managerName: 'Yogesh', email: 'vishwa@techconz.com', phone: '1234567890', branch: 'COIMBATORE', city: 'Salem', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC010', code: 'EMPC010', name: 'BARATH S', designation: 'Associate Software Engineer', department: 'WEB DEVELOPMENT', managerId: 'EMPC004', managerName: 'BALAMURUGAN S', email: 'barath@techconzs.com', phone: '1234567890', branch: 'COIMBATORE', city: 'Tirupur', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC011', code: 'EMPC011', name: 'SUFIYAN S', designation: 'Associate Software Engineer', department: 'WEB DEVELOPMENT', managerId: 'EMPC004', managerName: 'BALAMURUGAN S', email: 'sufiyan@techconz.com', phone: '', branch: 'COIMBATORE', city: '', state: 'Tamil Nadu', country: 'India', status: 'Active' },
  { id: 'EMPC013', code: 'EMPC013', name: 'DHEVADHARSHINI', designation: 'Associate Software Engineer', department: 'WEB DEVELOPMENT', managerId: 'EMPC004', managerName: 'BALAMURUGAN S', email: 'dhevadharshini@techconz.com', phone: '9987650125', branch: 'COIMBATORE', city: 'coimbatore', state: 'Tamil Nadu', country: 'India', status: 'Active' }
];

const USER_AUTH_MODULES = [
  { key: 'dashboard', label: 'Dashboard', group: 'Core Screens' },
  { key: 'company', label: 'Company Setup (Main)', group: 'Company Setup Screens' },
  { key: 'company_profile', label: 'Company Profile', group: 'Company Setup Screens', indent: true },
  { key: 'company_domains', label: 'Domains Master', group: 'Company Setup Screens', indent: true },
  { key: 'company_departments', label: 'Departments Master', group: 'Company Setup Screens', indent: true },
  { key: 'company_employees', label: 'Employee Master', group: 'Company Setup Screens', indent: true },
  { key: 'company_serials', label: 'Document Numbering Rules', group: 'Company Setup Screens', indent: true },
  { key: 'clients', label: 'Client Master', group: 'Core Screens' },
  { key: 'projects', label: 'Projects Master', group: 'Core Screens' },
  { key: 'tasks', label: 'Task Management', group: 'Core Screens' },
  { key: 'emergency', label: 'Emergency Tasks', group: 'Core Screens' },
  { key: 'notifications', label: 'Notifications Center', group: 'Core Screens' },
  { key: 'activity_log', label: 'Activity Log', group: 'Core Screens' },
  { key: 'reports', label: 'Reports (Main Hub)', group: 'Report Screens' },
  { key: 'report_tasks', label: 'Task Execution Report', group: 'Report Screens', indent: true },
  { key: 'report_rescheduled', label: 'Reschedule Report', group: 'Report Screens', indent: true },
  { key: 'report_projects', label: 'Project Report', group: 'Report Screens', indent: true },
  { key: 'report_completed_projects', label: 'Completed Projects Report', group: 'Report Screens', indent: true },
  { key: 'report_clients', label: 'Client Report', group: 'Report Screens', indent: true },
  { key: 'report_emergency', label: 'Emergency Tasks Report', group: 'Report Screens', indent: true },
  { key: 'report_employees', label: 'Employee Productivity Report', group: 'Report Screens', indent: true },
  { key: 'report_managers', label: 'Team Leader Wise Report', group: 'Report Screens', indent: true },
  { key: 'report_manager_level', label: 'Manager Wise Report', group: 'Report Screens', indent: true },
  { key: 'report_password_changes', label: 'Password Change History Report', group: 'Report Screens', indent: true },
  { key: 'users', label: 'User Management (Main)', group: 'User & Security Screens' },
  { key: 'users_list', label: 'Users List', group: 'User & Security Screens', indent: true },
  { key: 'users_auth', label: 'Authorization Matrix', group: 'User & Security Screens', indent: true }
];

const USER_AUTH_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve'];

function buildRolePermissions(role) {
  const perms = {};
  USER_AUTH_MODULES.forEach((m) => {
    const k = m.key;
    if (role === 'Admin') {
      perms[k] = { view: true, create: true, edit: true, delete: true, approve: true };
    } else if (role === 'Manager') {
      const canViewMgrScope =
        k === 'dashboard' ||
        k === 'clients' ||
        k === 'projects' ||
        k === 'tasks' ||
        k === 'emergency' ||
        k === 'notifications' ||
        k === 'activity_log' ||
        k === 'company' ||
        k === 'company_employees' ||
        k === 'company_departments' ||
        k === 'reports' ||
        k === 'report_tasks' ||
        k === 'report_rescheduled' ||
        k === 'report_projects' ||
        k === 'report_completed_projects' ||
        k === 'report_clients' ||
        k === 'report_emergency' ||
        k === 'report_employees' ||
        k === 'report_managers' ||
        k === 'report_manager_level';
      const isEditableOp = ['clients', 'projects', 'tasks', 'emergency'].includes(k);
      perms[k] = {
        view: canViewMgrScope,
        create: isEditableOp,
        edit: isEditableOp,
        delete: k === 'tasks' || k === 'projects',
        approve: k === 'emergency' || k === 'tasks'
      };
    } else if (role === 'Team Leader') {
      const canViewTlScope =
        k === 'dashboard' ||
        k === 'clients' ||
        k === 'projects' ||
        k === 'tasks' ||
        k === 'emergency' ||
        k === 'notifications' ||
        k === 'activity_log' ||
        k === 'company' ||
        k === 'company_employees' ||
        k === 'reports' ||
        k === 'report_tasks' ||
        k === 'report_rescheduled' ||
        k === 'report_projects' ||
        k === 'report_completed_projects' ||
        k === 'report_clients' ||
        k === 'report_emergency' ||
        k === 'report_employees';
      const isEditableOp = ['clients', 'projects', 'tasks', 'emergency'].includes(k);
      perms[k] = {
        view: canViewTlScope,
        create: isEditableOp,
        edit: isEditableOp,
        delete: k === 'tasks' || k === 'projects',
        approve: k === 'emergency' || k === 'tasks'
      };
    } else {
      const empViewable = [
        'dashboard',
        'clients',
        'projects',
        'tasks',
        'emergency',
        'notifications',
        'activity_log',
        'reports',
        'report_tasks',
        'report_rescheduled',
        'report_projects',
        'report_completed_projects',
        'report_clients',
        'report_emergency',
        'report_employees'
      ].includes(k);
      perms[k] = {
        view: empViewable,
        create: k === 'emergency',
        edit: k === 'tasks',
        delete: false,
        approve: false
      };
    }
  });
  return perms;
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function sha256Hex(input = '') {
  const bytes = Array.from(new TextEncoder().encode(String(input)));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length + 8) % 64 !== 0) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  for (let i = 3; i >= 0; i--) bytes.push((hi >>> (i * 8)) & 0xff);
  for (let i = 3; i >= 0; i--) bytes.push((lo >>> (i * 8)) & 0xff);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  const w = new Array(64);

  for (let i = 0; i < bytes.length; i += 64) {
    for (let t = 0; t < 16; t++) {
      const j = i + t * 4;
      w[t] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

function generateSaltHex() {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint8Array(8);
    window.crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
}

function createPasswordDigest(plainPassword = '') {
  const salt = generateSaltHex();
  return `sha256$${salt}$${sha256Hex(`${salt}:${String(plainPassword)}`)}`;
}

function verifyUserPassword(userObj, candidatePassword = '') {
  if (!userObj) return false;
  const candidate = String(candidatePassword ?? '');
  if (typeof userObj.passwordHash === 'string' && userObj.passwordHash.startsWith('sha256$')) {
    const parts = userObj.passwordHash.split('$');
    if (parts.length !== 3) return false;
    return sha256Hex(`${parts[1]}:${candidate}`) === parts[2];
  }
  if (typeof userObj.password === 'string' && userObj.password.length > 0) {
    return userObj.password === candidate;
  }
  return false;
}

function migrateUserWithoutPlaintext(u) {
  if (!u || typeof u !== 'object') return u;
  const { password, ...rest } = u;
  const resolvedHash =
    typeof rest.passwordHash === 'string' && rest.passwordHash.startsWith('sha256$')
      ? rest.passwordHash
      : createPasswordDigest(typeof password === 'string' && password ? password : '123');
  return {
    ...rest,
    passwordHash: resolvedHash,
    hasActivePassword: rest.status !== 'Inactive' && Boolean(resolvedHash)
  };
}

function stripUserAuthSecrets(u) {
  if (!u || typeof u !== 'object') return u;
  const { password, passwordHash, ...safeUser } = u;
  return {
    ...safeUser,
    hasActivePassword: safeUser.status !== 'Inactive' && Boolean(passwordHash || password || safeUser.hasActivePassword)
  };
}

const DEFAULT_USERS = [
  { id: 'USER001', username: 'USER001', fullName: 'System Admin', role: 'Admin', phone: '', email: 'admin@techconz.com', employeeId: 'EMPC001', status: 'Active', permissions: buildRolePermissions('Admin') },
  { id: 'USER002', username: 'USER002', fullName: 'VEERAMANI K', role: 'Manager', phone: '9043193521', email: 'veeramani@techconz.com', employeeId: 'EMPC002', status: 'Active', permissions: buildRolePermissions('Manager') },
  { id: 'USER004', username: 'USER004', fullName: 'BALAMURUGAN S', role: 'Team Leader', phone: '9876543210', email: 'bala@techconz.com', employeeId: 'EMPC004', status: 'Active', permissions: buildRolePermissions('Team Leader') },
  { id: 'USER0014', username: 'USER0014', fullName: 'Yogesh', role: 'Team Leader', phone: '9524818552', email: 'yogesh@techconz.com', employeeId: 'EMPC014', status: 'Active', permissions: buildRolePermissions('Team Leader') },
  { id: 'USER003', username: 'USER003', fullName: 'YOGA SUNDER S', role: 'Employee', phone: '1234567890', email: 'yogasunder@techconzs.com', employeeId: 'EMPC003', status: 'Active', permissions: buildRolePermissions('Employee') },
  { id: 'USER005', username: 'USER005', fullName: 'CHELLA PANDI R', role: 'Employee', phone: '6380010967', email: 'chellapandi@techconz.com', employeeId: 'EMPC005', status: 'Active', permissions: buildRolePermissions('Employee') },
  { id: 'USER007', username: 'USER007', fullName: 'THIYAGU S', role: 'Employee', phone: '', email: 'thiyagu@techconz.com', employeeId: 'EMPC007', status: 'Active', permissions: buildRolePermissions('Employee') },
  { id: 'USER008', username: 'USER008', fullName: 'GOPAL GRV', role: 'Employee', phone: '', email: 'gopal@techconz.com', employeeId: 'EMPC008', status: 'Active', permissions: buildRolePermissions('Employee') },
  { id: 'USER009', username: 'USER009', fullName: 'VISHWARAM J', role: 'Employee', phone: '1234567890', email: 'vishwa@techconz.com', employeeId: 'EMPC009', status: 'Active', permissions: buildRolePermissions('Employee') },
  { id: 'USER010', username: 'USER010', fullName: 'BARATH S', role: 'Employee', phone: '1234567890', email: 'barath@techconzs.com', employeeId: 'EMPC010', status: 'Active', permissions: buildRolePermissions('Employee') },
  { id: 'USER011', username: 'USER011', fullName: 'SUFIYAN S', role: 'Employee', phone: '', email: 'sufiyan@techconz.com', employeeId: 'EMPC011', status: 'Active', permissions: buildRolePermissions('Employee') },
  { id: 'USER013', username: 'USER013', fullName: 'DHEVADHARSHINI', role: 'Employee', phone: '9987650125', email: 'dhevadharshini@techconz.com', employeeId: 'EMPC013', status: 'Active', permissions: buildRolePermissions('Employee') }
].map((u) => migrateUserWithoutPlaintext(u));

const DEFAULT_PROJECTS = [
  { id: 'PROJ001', code: 'PROJ001', name: 'CHPL ERP', clientId: 'CLI003', clientName: 'Chennai Hitech Engineering (P) Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2025-12-01', endDate: '2026-12-31', description: 'Product: NEXORA-ENTERPRISE • Scopes: Sales, Purchase, Production, Quality', status: 'Active' },
  { id: 'PROJ002', code: 'PROJ002', name: 'EFS ERP', clientId: 'CLI002', clientName: 'Energy Fitness and Sports', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-04-01', endDate: '2026-12-31', description: 'Product: NEXORA-ENTERPRISE • Scopes: Sales, Purchase, Finance', status: 'Active' },
  { id: 'PROJ003', code: 'PROJ003', name: 'V-TORK ERP', clientId: 'CLI001', clientName: 'V-Tork Controls', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2025-11-01', endDate: '2026-12-31', description: 'Product: NEXORA-ENTERPRISE • Scopes: Sales, Purchase', status: 'Active' },
  { id: 'PROJ004', code: 'PROJ004', name: 'OBAIDANI ERP', clientId: 'CLI007', clientName: 'Dar al Obaidani', domain: 'WEB APP', country: 'Oman', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-01-01', endDate: '2027-03-10', description: 'Product: NEXORA-ENTERPRISE • Scopes: Sales, Purchase, Production, Finance, Payroll', status: 'Active' },
  { id: 'PROJ005', code: 'PROJ005', name: 'Fabricator', clientId: 'CLI008', clientName: 'Fabrication test company', domain: 'WEB APP', country: 'India', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC014', projectManagerName: 'Yogesh', startDate: '2026-10-01', endDate: '2027-02-28', description: 'Product: fabricator • Scopes: Sales, Purchase, Production, Finance, Quality, Sub-Contract', status: 'Active' },
  { id: 'PROJ006', code: 'PROJ006', name: 'Nexora AuditOne', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-10-29', endDate: '2026-11-30', description: 'Product: Nexora-AuditOne', status: 'Active' },
  { id: 'PROJ007', code: 'PROJ007', name: 'Nexora JewelOne', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-10-29', endDate: '2026-11-30', description: 'Product: Nexora JewelOne', status: 'Active' },
  { id: 'PROJ008', code: 'PROJ008', name: 'Nexora Kemach', clientId: 'CLI004', clientName: 'Kemach Equipments Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC014', projectManagerName: 'Yogesh', startDate: '2026-08-01', endDate: '2026-11-30', description: 'Product: kemach • Scopes: Sales, Purchase, Finance', status: 'Active' },
  { id: 'PROJ009', code: 'PROJ009', name: 'Nexora Engage', clientId: 'CLI010', clientName: 'Nikavi', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-09-01', endDate: '2026-12-31', description: 'Product: Nexora-Engage • Scopes: Sales, Purchase, Whatapp intergration, SAP Integration, TeleCalling / My Operator, Bio-Metric Integration, Reports, Vehicle Management, Attendance Management, Assets / Expense Management', status: 'Active' },
  { id: 'PROJ010', code: 'PROJ010', name: 'Mazian ERP', clientId: 'CLI006', clientName: 'Mazain Sohar Trading Company LLC', domain: 'WEB APP', country: 'Oman', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-01-02', endDate: '2026-12-31', description: 'Product: Nexora-Enterprises • Scopes: Sales, Purchase, Finance, Reports', status: 'Active' },
  { id: 'PROJ011', code: 'PROJ011', name: 'Nexora CRM', clientId: 'CLI011', clientName: 'CTC PRAEZISION TOOLS', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-10-01', endDate: '2026-12-31', description: 'Product: Nexora-CRM', status: 'Active' },
  { id: 'PROJ012', code: 'PROJ012', name: 'Nexora CivilOne', clientId: 'CLI010', clientName: 'Nikavi', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-07-01', endDate: '2026-12-31', description: 'Product: Nexora -CivilOne • Scopes: Inbound / Outbound, Attendance Management, Reports', status: 'Active' },
  { id: 'PROJ013', code: 'PROJ013', name: 'Nexora TechCare', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-10-01', endDate: '2026-12-31', description: 'Product: Nexora- TechCare • Scopes: Sales, Purchase, Production, Finance, Service', status: 'Active' },
  { id: 'PROJ014', code: 'PROJ014', name: 'Nexora FoodOne', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-11-05', endDate: '2026-12-31', description: 'Product: Nexora - FoodOne • Scopes: Sales, Purchase, Production', status: 'Active' },
  { id: 'PROJ015', code: 'PROJ015', name: 'Nexora RealOne', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-11-05', endDate: '2026-12-31', description: 'Product: Nexora - RealOne • Scopes: Sales, Purchase, Production', status: 'Active' },
  { id: 'PROJ016', code: 'PROJ016', name: 'Nexora SalesB2B', clientId: 'CLI012', clientName: 'Kayal', domain: 'WEB APP', country: 'India', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC014', projectManagerName: 'Yogesh', startDate: '2026-11-01', endDate: '2027-05-31', description: 'Product: Nexora sales • Scopes: Finance, Sales, Business panter, Reports', status: 'Active' },
  { id: 'PROJ017', code: 'PROJ017', name: 'Nexora POS', clientId: 'CLI012', clientName: 'Kayal', domain: 'WEB APP', country: 'India', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC014', projectManagerName: 'Yogesh', startDate: '2026-11-01', endDate: '2027-05-31', description: 'Product: Nexora POS • Scopes: Production, Purchase, Sales, Finance, Quality, Reports, Business panter', status: 'Active' },
  { id: 'PROJ018', code: 'PROJ018', name: 'Payroll', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC014', projectManagerName: 'Yogesh', startDate: '2026-10-01', endDate: '2026-12-31', description: 'Product: payroll • Scopes: Payroll, Reports', status: 'Active' },
  { id: 'PROJ019', code: 'PROJ019', name: 'Nexora Lubrication', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC014', projectManagerName: 'Yogesh', startDate: '2026-11-19', endDate: '2027-02-28', description: 'Product: Max Lubrication • Scopes: Sales, Purchase, Production, Finance, Quality, Sub-Contract, Reports, Business panter', status: 'Active' },
  { id: 'PROJ020', code: 'PROJ020', name: 'HIAMA ERP', clientId: 'CLI005', clientName: 'Haima Services Trading and Cont.', domain: 'WEB APP', country: 'Oman', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2024-12-24', endDate: '2026-12-31', description: 'Product: Nexora-Enterprises • Scopes: Purchase, Reports', status: 'Active' },
  { id: 'PROJ021', code: 'PROJ021', name: 'Shaleem ERP', clientId: 'CLI013', clientName: 'Shaleem Petroleum', domain: 'WEB APP', country: 'Oman', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-10-01', endDate: '2026-12-31', description: 'Product: Nexora-Enterprises • Scopes: Sales, Purchase', status: 'Active' },
  { id: 'PROJ022', code: 'PROJ022', name: 'Nexora HRMS', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'MOBILE APPLICATION', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC014', projectManagerName: 'Yogesh', startDate: '2026-12-01', endDate: '2027-03-31', description: 'Product: Nexora HRMS • Scopes: Payroll', status: 'Active' },
  { id: 'PROJ023', code: 'PROJ023', name: 'Nexora Saas', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-12-01', endDate: '2027-03-31', description: 'Product: Nexora SaaS', status: 'Active' },
  { id: 'PROJ024', code: 'PROJ024', name: 'Nexora TempleOne', clientId: 'CLI009', clientName: 'Techconzs Nexora Pvt Ltd', domain: 'WEB APP', country: 'India', department: 'WEB DEVELOPMENT', managerId: 'EMPC002', managerName: 'VEERAMANI K', projectManagerId: 'EMPC004', projectManagerName: 'BALAMURUGAN S', startDate: '2026-12-29', endDate: '2027-01-30', description: 'Product: Nexora TempleOne • Scopes: Finance, Assets / Expense Management, Business panter', status: 'Active' }
];

const DEFAULT_TASKS = [];

const DEFAULT_EMERGENCY_TASKS = [];

const DEFAULT_SERIALS = {
  clientPrefix: 'CLT',
  clientNext: 101,
  employeePrefix: 'EMP',
  employeeNext: 101,
  projectPrefix: 'PRJ',
  projectNext: 101,
  taskPrefix: 'TSK',
  taskNext: 101,
  emergencyPrefix: 'EMG',
  emergencyNext: 101
};

const DEFAULT_NOTIFICATIONS = [];

const DEFAULT_ACTIVITY_LOGS = [];

// ============================================================================
// 2. HELPERS & LOGO PROCESSOR
// ============================================================================
function safeText(val, fallback = '') {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  return fallback;
}

function formatDurationLabel(hhmm) {
  const str = safeText(hhmm).trim();
  if (!str) return '—';
  const parts = str.split(':');
  if (parts.length !== 2) return str;
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  const human = h > 0 && m > 0 ? `${h} hr ${m} min` : h > 0 ? `${h} hr` : `${m} min`;
  return `${h}:${String(m).padStart(2, '0')} (${human})`;
}

function durationToMinutes(hhmm) {
  const str = safeText(hhmm).trim();
  if (!str || !str.includes(':')) return 0;
  const [h, m] = str.split(':').map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

function minutesToHHMM(totalMins) {
  const safeMins = Math.max(1, Math.round(totalMins));
  const h = Math.floor(safeMins / 60);
  const m = safeMins % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

function formatClockNow() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatExactDateTime(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const timeStr = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  return `${dd}-${mm}-${yyyy}, ${timeStr}`;
}

function formatTodayPill() {
  return new Date().toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function getInitials(name) {
  const parts = safeText(name, 'U').trim().split(/\s+/);
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || 'U';
}

function processAndTrimLogo(dataUrl, callback) {
  if (!dataUrl) return callback('');
  const img = new Image();
  img.onload = () => {
    try {
      const maxDim = 420;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const { data } = imageData;

      // Detect opaque light/white background sheet from border corners
      const cornerCoords = [
        [0, 0],
        [w - 1, 0],
        [0, h - 1],
        [w - 1, h - 1],
      ];
      const lightCorners = cornerCoords
        .map(([cx, cy]) => {
          const i = (cy * w + cx) * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          return a > 200 && r > 205 && g > 205 && b > 205 && sat < 28 ? [r, g, b] : null;
        })
        .filter(Boolean);

      if (lightCorners.length >= 3) {
        const bgR = lightCorners.reduce((s, c) => s + c[0], 0) / lightCorners.length;
        const bgG = lightCorners.reduce((s, c) => s + c[1], 0) / lightCorners.length;
        const bgB = lightCorners.reduce((s, c) => s + c[2], 0) / lightCorners.length;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 0) continue;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
          if (dist < 34 && sat < 28 && r > 195 && g > 195 && b > 195) {
            data[i + 3] = 0;
          } else if (dist < 54 && sat < 26 && r > 180 && g > 180 && b > 180) {
            // Soft feather along edge pixels next to removed light background
            data[i + 3] = Math.round(data[i + 3] * ((dist - 34) / 20));
          }
        }
        ctx.putImageData(imageData, 0, 0);
      }

      let top = h, bottom = 0, left = w, right = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const alpha = data[idx + 3];
          const isWhite = data[idx] > 246 && data[idx + 1] > 246 && data[idx + 2] > 246;
          if (alpha > 15 && !isWhite) {
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }
      }

      if (right >= left && bottom >= top) {
        const pad = 4;
        const sx = Math.max(0, left - pad);
        const sy = Math.max(0, top - pad);
        const sw = Math.min(w - sx, right - left + pad * 2);
        const sh = Math.min(h - sy, bottom - top + pad * 2);
        const trimmed = document.createElement('canvas');
        trimmed.width = sw;
        trimmed.height = sh;
        trimmed.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
        callback(trimmed.toDataURL('image/png'));
      } else {
        callback(canvas.toDataURL('image/png'));
      }
    } catch {
      callback(dataUrl);
    }
  };
  img.onerror = () => callback(dataUrl);
  img.src = dataUrl;
}

function loadPersistentState(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null && raw !== undefined && raw !== '') {
      const parsed = JSON.parse(raw);
      if (Array.isArray(fallback)) {
        if (Array.isArray(parsed)) return parsed;
      } else if (parsed && typeof parsed === 'object') {
        return { ...fallback, ...parsed };
      }
    }
  } catch (err) {
    console.warn('Storage load fallback for', key, err);
  }
  return fallback;
}

function savePersistentState(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('Storage save error for', key, err);
  }
}

// ============================================================================
// 3. INLINE SVG ICON SYSTEM
// ============================================================================
function Icon({ name, className = 'w-4 h-4' }) {
  const icons = {
    dashboard: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </svg>
    ),
    building: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h1M14 10h1M9 14h1M14 14h1" />
      </svg>
    ),
    client: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
    folder: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
      </svg>
    ),
    tasks: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    ),
    alert: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    ),
    chart: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </svg>
    ),
    users: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    ),
    plus: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    ),
    search: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
    ),
    edit: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
      </svg>
    ),
    trash: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      </svg>
    ),
    x: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    ),
    check: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    ),
    bell: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    ),
    moon: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    ),
    sun: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="5" />
        <line x1="12" y1="1" x2="12" y2="3" />
        <line x1="12" y1="21" x2="12" y2="23" />
        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
        <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
        <line x1="1" y1="12" x2="3" y2="12" />
        <line x1="21" y1="12" x2="23" y2="12" />
        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
        <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
      </svg>
    ),
    globe: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="10" />
        <line x1="2" y1="12" x2="22" y2="12" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
    ),
    download: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
    ),
    upload: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
      </svg>
    ),
    logout: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <polyline points="16 17 21 12 16 7" />
        <line x1="21" y1="12" x2="9" y2="12" />
      </svg>
    ),
    arrowLeft: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
        <line x1="19" y1="12" x2="5" y2="12" />
        <polyline points="12 19 5 12 12 5" />
      </svg>
    ),
    shield: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
    settings: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    ),
    palette: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
        <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
        <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
        <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
        <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
      </svg>
    ),
    eye: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    ),
    eyeOff: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    ),
    send: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <line x1="22" y1="2" x2="11" y2="13" />
        <polygon points="22 2 15 22 11 13 2 9 22 2" />
      </svg>
    ),
    chevronLeft: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
        <polyline points="15 18 9 12 15 6" />
      </svg>
    ),
    chevronRight: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    ),
    domain: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
    ),
    hash: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <line x1="4" y1="9" x2="20" y2="9" />
        <line x1="4" y1="15" x2="20" y2="15" />
        <line x1="10" y1="3" x2="8" y2="21" />
        <line x1="16" y1="3" x2="14" y2="21" />
      </svg>
    ),
    activity: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
    menu: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
        <line x1="3" y1="6" x2="21" y2="6" />
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="3" y1="18" x2="21" y2="18" />
      </svg>
    ),
    filter: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
      </svg>
    ),
    mic: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    ),
    volume: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
      </svg>
    ),
    volumeOff: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <line x1="23" y1="9" x2="17" y2="15" />
        <line x1="17" y1="9" x2="23" y2="15" />
      </svg>
    ),
    sparkles: (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z" />
      </svg>
    )
  };
  return icons[name] || null;
}

// ============================================================================
// 4. STATUS & PRIORITY BADGES
// ============================================================================
function StatusBadge({ status }) {
  const s = safeText(status, 'Open');
  const styles = {
    Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Inactive: 'bg-slate-100 text-slate-600 border-slate-200',
    Unassigned: 'bg-amber-50 text-amber-700 border-amber-200',
    Assigned: 'bg-slate-100 text-slate-700 border-slate-200',
    Open: 'bg-sky-50 text-sky-700 border-sky-200',
    Processing: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    'In Progress': 'bg-indigo-50 text-indigo-700 border-indigo-200',
    'Solution Provided': 'bg-amber-50 text-amber-800 border-amber-200',
    Close: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    'Pending TL Approval': 'bg-amber-50 text-amber-800 border-amber-200',
    Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Rescheduled: 'bg-sky-50 text-sky-700 border-sky-200'
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${styles[s] || styles.Open}`}>
      {s}
    </span>
  );
}

function PriorityBadge({ priority }) {
  const p = safeText(priority, 'Medium');
  const styles = {
    High: 'bg-rose-50 text-rose-700 border-rose-200',
    Medium: 'bg-amber-50 text-amber-700 border-amber-200',
    Low: 'bg-slate-100 text-slate-600 border-slate-200'
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${styles[p] || styles.Medium}`}>
      {p}
    </span>
  );
}

function RescheduleTimeBox({
  title,
  currentDeadline = '',
  onConfirm,
  onCancel,
  compact = false
}) {
  const [hours, setHours] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [timeError, setTimeError] = useState('');
  const inputRef = useRef(null);
  const activeSegmentRef = useRef('hours');
  const freshSegmentRef = useRef(true);

  const formattedValue = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  const addedMins = hours * 60 + minutes;
  const previewDeadline =
    addedMins > 0 && currentDeadline
      ? minutesToHHMM(durationToMinutes(currentDeadline) + addedMins)
      : '';

  const selectSegment = (segment) => {
    activeSegmentRef.current = segment;
    freshSegmentRef.current = true;
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      if (segment === 'hours') {
        el.setSelectionRange(0, 2);
      } else {
        el.setSelectionRange(3, 5);
      }
    });
  };

  const handleKeyDown = (e) => {
    const key = e.key;
    if (key === 'Tab' || key === 'Enter' || key === 'Escape') {
      if (key === 'Enter') {
        e.preventDefault();
        handleConfirm();
      }
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const el = e.currentTarget;
    const selStart = el.selectionStart ?? 0;
    const selEnd = el.selectionEnd ?? 0;
    const inHours = selStart <= 2 && !(selStart === 0 && selEnd === 5 && activeSegmentRef.current === 'minutes');
    const segment = selStart >= 3 ? 'minutes' : inHours ? 'hours' : activeSegmentRef.current;

    if (key === ':' || key === 'ArrowRight') {
      e.preventDefault();
      selectSegment('minutes');
      return;
    }

    if (key === 'ArrowLeft') {
      e.preventDefault();
      selectSegment('hours');
      return;
    }

    if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      if (timeError) setTimeError('');
      if (selStart === 0 && selEnd === 5) {
        setHours(0);
        setMinutes(0);
        selectSegment('hours');
        return;
      }
      if (segment === 'hours') {
        setHours((h) => (freshSegmentRef.current ? 0 : Math.floor(h / 10)));
        freshSegmentRef.current = false;
        requestAnimationFrame(() => inputRef.current?.setSelectionRange(0, 2));
      } else {
        setMinutes((m) => (freshSegmentRef.current ? 0 : Math.floor(m / 10)));
        freshSegmentRef.current = false;
        requestAnimationFrame(() => inputRef.current?.setSelectionRange(3, 5));
      }
      return;
    }

    if (/^\d$/.test(key)) {
      e.preventDefault();
      if (timeError) setTimeError('');
      const digit = Number(key);
      if (segment === 'hours') {
        setHours((h) => {
          if (freshSegmentRef.current) return digit;
          return Math.min(99, (h % 10) * 10 + digit);
        });
        freshSegmentRef.current = false;
        activeSegmentRef.current = 'hours';
        requestAnimationFrame(() => inputRef.current?.setSelectionRange(0, 2));
      } else {
        setMinutes((m) => {
          if (freshSegmentRef.current) return digit;
          const candidate = (m % 10) * 10 + digit;
          return candidate <= 59 ? candidate : digit;
        });
        freshSegmentRef.current = false;
        activeSegmentRef.current = 'minutes';
        requestAnimationFrame(() => inputRef.current?.setSelectionRange(3, 5));
      }
      return;
    }

    e.preventDefault();
  };

  const handleChange = (e) => {
    const raw = String(e.target.value || '').trim();
    if (timeError) setTimeError('');
    if (!raw) {
      setHours(0);
      setMinutes(0);
      selectSegment('hours');
      return;
    }
    const hhmmMatch = raw.match(/^(\d{1,3}):(\d{1,2})$/);
    if (hhmmMatch) {
      setHours(Math.min(99, parseInt(hhmmMatch[1], 10) || 0));
      setMinutes(Math.min(59, parseInt(hhmmMatch[2], 10) || 0));
      return;
    }
    const digitsOnly = raw.replace(/\D/g, '');
    if (digitsOnly.length >= 3) {
      const padded = digitsOnly.slice(-4).padStart(4, '0');
      setHours(Math.min(99, parseInt(padded.slice(0, 2), 10) || 0));
      setMinutes(Math.min(59, parseInt(padded.slice(2, 4), 10) || 0));
    } else if (digitsOnly.length > 0) {
      setHours(Math.min(99, parseInt(digitsOnly, 10) || 0));
      setMinutes(0);
    } else {
      setHours(0);
      setMinutes(0);
    }
  };

  const handleConfirm = () => {
    if (addedMins <= 0) {
      setTimeError('Enter additional time greater than 00:00 (e.g. 00:30 or 01:00).');
      return;
    }
    setTimeError('');
    onConfirm?.(formattedValue);
  };

  return (
    <div className={`${compact ? 'p-2.5' : 'p-3.5'} rounded-xl bg-slate-50 border border-slate-200 space-y-2`}>
      {title && <div className="text-xs font-extrabold text-slate-900">{title}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] font-bold text-slate-700">
          How much additional time is required to complete the task? (HH:MM)
        </label>
        <span className="text-[10px] text-slate-500">Always HH:MM (00:00)</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          value={formattedValue}
          onKeyDown={handleKeyDown}
          onChange={handleChange}
          onClick={(e) => {
            const pos = e.currentTarget.selectionStart ?? 0;
            selectSegment(pos >= 3 ? 'minutes' : 'hours');
          }}
          onFocus={(e) => {
            const pos = e.currentTarget.selectionStart ?? 0;
            selectSegment(pos >= 3 ? 'minutes' : activeSegmentRef.current || 'hours');
          }}
          aria-label="Additional time in HH:MM format"
          className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-slate-900 text-center tracking-wider"
        />
        <button
          type="button"
          onClick={handleConfirm}
          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
        >
          Confirm Reschedule
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[11px] font-bold cursor-pointer"
        >
          Cancel
        </button>
      </div>
      {previewDeadline && (
        <div className="text-[11px] font-semibold text-sky-700">
          Updated deadline: {formatDurationLabel(previewDeadline)}
        </div>
      )}
      {timeError && <div className="text-[11px] font-semibold text-rose-600">{timeError}</div>}
    </div>
  );
}

function NexoraBrandLogo({ theme = 'dark', size = 'md', className = '' }) {
  const fullText = 'TASK ONE...';
  const [charCount, setCharCount] = useState(fullText.length);

  useEffect(() => {
    let cancelled = false;
    let timerId = null;

    const runCycle = (phase, count) => {
      if (cancelled) return;
      if (phase === 'typing') {
        setCharCount(count);
        if (count < fullText.length) {
          timerId = window.setTimeout(() => runCycle('typing', count + 1), 145);
        } else {
          timerId = window.setTimeout(() => runCycle('hold', fullText.length), 2600);
        }
      } else if (phase === 'hold') {
        timerId = window.setTimeout(() => runCycle('blank', 0), 100);
      } else {
        setCharCount(0);
        timerId = window.setTimeout(() => runCycle('typing', 1), 520);
      }
    };

    runCycle('typing', 1);
    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
    };
  }, []);

  const rawGradId = useId();
  const gradId = `nexoraGrad-${String(rawGradId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const isLight = theme === 'light';
  const sizeCfg =
    size === 'lg'
      ? {
          gap: 'gap-3',
          icon: 'w-10 h-12',
          title: 'text-[23px] tracking-[0.2em]',
          sub: 'text-[11px] tracking-[0.28em] min-h-[15px]'
        }
      : size === 'sm'
      ? {
          gap: 'gap-1.5',
          icon: 'w-6 h-7',
          title: 'text-[13.5px] tracking-[0.16em]',
          sub: 'text-[8px] tracking-[0.22em] min-h-[11px]'
        }
      : {
          gap: 'gap-2',
          icon: 'w-7 h-9',
          title: 'text-[16px] tracking-[0.17em]',
          sub: 'text-[8.5px] tracking-[0.23em] min-h-[12px]'
        };

  return (
    <div className={`inline-flex items-center ${sizeCfg.gap} select-none ${className}`}>
      <svg
        viewBox="0 0 96 118"
        className={`${sizeCfg.icon} shrink-0`}
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M84 4L84 22C84 34 76 41 61 46C44 51 28 56 19 69C12 61 11 49 12 40C13 28 24 23 42 18L84 4Z"
          fill="#ff6d00"
        />
        <path
          d="M84 45L84 63C84 75 76 82 61 87C44 92 28 97 19 110C12 102 11 90 12 81C13 69 24 64 42 59L84 45Z"
          fill="#ff6d00"
        />
        <path
          d="M84 77L46 98L84 114Z"
          fill="#ff6d00"
        />
      </svg>
      <div className="text-left leading-none">
        <div
          className={`${sizeCfg.title} font-black uppercase ${
            isLight ? 'text-slate-900' : 'text-white'
          }`}
        >
          NEX<span style={{ color: '#ff6d00' }}>O</span>RA
        </div>
        <div
          style={{ color: '#ff6d00' }}
          className={`${sizeCfg.sub} font-bold uppercase mt-1 whitespace-nowrap`}
        >
          {charCount > 0 ? fullText.slice(0, charCount) : '\u00A0'}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 5. LOGIN SCREEN
// ============================================================================
function TransparentLogo({ src, alt, className = '' }) {
  const [cleanSrc, setCleanSrc] = useState(src || '');
  useEffect(() => {
    let active = true;
    if (!src) {
      setCleanSrc('');
      return () => { active = false; };
    }
    processAndTrimLogo(src, (processed) => {
      if (active) setCleanSrc(processed || src);
    });
    return () => { active = false; };
  }, [src]);
  if (!cleanSrc) return null;
  return <img src={cleanSrc} alt={alt} className={className} />;
}

function LoginScreen({ company, users, employees = [], onLogin, onResetPassword }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('123');
  const [showPass, setShowPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [infoBanner, setInfoBanner] = useState('');

  // Forgot Password Email OTP Flow
  const [forgotOpen, setForgotOpen] = useState(false);
  const [fpStep, setFpStep] = useState(1); // 1: Fixed User ID + Registered Email, 2: Enter Email OTP, 3: New + Confirm Password
  const [fpUserId, setFpUserId] = useState('');
  const [fpSenderEmail, setFpSenderEmail] = useState('');
  const [fpRegisteredEmail, setFpRegisteredEmail] = useState('');
  const [fpOtpInput, setFpOtpInput] = useState('');
  const [fpResetToken, setFpResetToken] = useState('');
  const [fpMaskedEmail, setFpMaskedEmail] = useState('');
  const [fpExpiresAt, setFpExpiresAt] = useState(0);
  const [fpResendAvailableAt, setFpResendAvailableAt] = useState(0);
  const [fpNow, setFpNow] = useState(() => Date.now());
  const [fpNewPass, setFpNewPass] = useState('');
  const [fpConfirmPass, setFpConfirmPass] = useState('');
  const [fpError, setFpError] = useState('');
  const [fpSuccess, setFpSuccess] = useState('');
  const [fpSending, setFpSending] = useState(false);
  const [fpVerifying, setFpVerifying] = useState(false);

  useEffect(() => {
    if (!forgotOpen || fpStep !== 2) return undefined;
    setFpNow(Date.now());
    const timer = window.setInterval(() => {
      setFpNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [forgotOpen, fpStep]);

  const fpExpirySecondsLeft = fpExpiresAt > 0 ? Math.max(0, Math.ceil((fpExpiresAt - fpNow) / 1000)) : 0;
  const fpResendSecondsLeft =
    fpResendAvailableAt > 0 ? Math.max(0, Math.ceil((fpResendAvailableAt - fpNow) / 1000)) : 0;
  const formatOtpCountdown = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const maskEmailDisplay = (emailVal = '') => {
    const clean = safeText(emailVal).trim();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 1) return clean;
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx);
    return `${local[0]}${'*'.repeat(Math.max(2, local.length - 2))}${local.slice(-1)}${domain}`;
  };

  const findForgotUser = (idValue = '') => {
    const clean = safeText(idValue).trim().toLowerCase();
    if (!clean) return null;
    return (
      (Array.isArray(users) ? users : []).find(
        (u) =>
          safeText(u.username).trim().toLowerCase() === clean ||
          safeText(u.id).trim().toLowerCase() === clean ||
          safeText(u.fullName).trim().toLowerCase() === clean ||
          safeText(u.email).trim().toLowerCase() === clean ||
          (clean === 'admin' && safeText(u.id).trim().toUpperCase() === 'USER001')
      ) || null
    );
  };

  const findLinkedEmployee = (userObj) => {
    if (!userObj) return null;
    const list = Array.isArray(employees) ? employees : [];
    return (
      list.find(
        (e) =>
          Boolean(userObj.employeeId) &&
          (e.id === userObj.employeeId || e.code === userObj.employeeId)
      ) ||
      list.find(
        (e) =>
          Boolean(userObj.fullName) &&
          safeText(e.name).trim().toLowerCase() === safeText(userObj.fullName).trim().toLowerCase()
      ) ||
      null
    );
  };

  const resolveUserRegisteredEmail = (userObj) => {
    if (!userObj) return '';
    if (safeText(userObj.email).trim()) return safeText(userObj.email).trim();
    return safeText(findLinkedEmployee(userObj)?.email).trim();
  };

  const resolveCompanySenderEmail = () => safeText(company?.email).trim();

  const openForgotModal = () => {
    const trimmedLoginId = username.trim();
    if (!trimmedLoginId) {
      setError('Please enter your User ID first before clicking Forgot Password.');
      return;
    }
    setError('');
    const matched = findForgotUser(trimmedLoginId);
    const resolvedId = matched ? safeText(matched.username) : trimmedLoginId;
    const fetchedEmail = matched ? resolveUserRegisteredEmail(matched) : '';
    const companyEmail = resolveCompanySenderEmail();
    const validCompanyEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(companyEmail) ? companyEmail : '';
    setFpUserId(resolvedId);
    setFpSenderEmail(validCompanyEmail || companyEmail);
    setFpRegisteredEmail(fetchedEmail);
    setFpOtpInput('');
    setFpResetToken('');
    setFpMaskedEmail(fetchedEmail ? maskEmailDisplay(fetchedEmail) : '');
    setFpExpiresAt(0);
    setFpResendAvailableAt(0);
    setFpNewPass('');
    setFpConfirmPass('');
    setFpError(
      !matched
        ? 'User ID not found in User Management.'
        : matched.status === 'Inactive'
        ? 'This user account is Inactive. Please contact your Administrator.'
        : !validCompanyEmail
        ? 'No valid Official Email address is configured in Company Setup.'
        : !fetchedEmail
        ? 'No email address is registered for this User ID in User Management.'
        : ''
    );
    setFpSuccess('');
    setFpStep(1);
    setForgotOpen(true);
  };

  const dispatchEmailOtpRequest = async () => {
    setFpError('');
    setFpSuccess('');

    const cleanId = fpUserId.trim();
    const matchedUser = findForgotUser(cleanId);
    if (!matchedUser) {
      setFpError('User ID not found in User Management.');
      return;
    }
    if (matchedUser.status === 'Inactive') {
      setFpError('This user account is Inactive. Please contact your Administrator.');
      return;
    }

    const companyEmail = resolveCompanySenderEmail();
    if (!companyEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(companyEmail)) {
      setFpSenderEmail(companyEmail);
      setFpError('No valid Official Email address is configured in Company Setup.');
      return;
    }

    const regEmail = resolveUserRegisteredEmail(matchedUser);
    if (!regEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail)) {
      setFpError('No valid email address is registered for this User ID in User Management.');
      return;
    }

    setFpSenderEmail(companyEmail);
    setFpRegisteredEmail(regEmail);
    setFpSending(true);
    try {
      const res = await fetch('/api/auth/send-email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: matchedUser.username,
          registeredEmail: regEmail,
          senderEmail: companyEmail,
          companyName: safeText(company?.name).trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const now = Date.now();
        setFpOtpInput('');
        setFpResetToken('');
        setFpSenderEmail(data.senderEmail || companyEmail);
        setFpMaskedEmail(data.maskedEmail || data.maskedTarget || maskEmailDisplay(regEmail));
        setFpExpiresAt(Number(data.expiresAt) || now + (Number(data.expiresInSeconds) || 300) * 1000);
        setFpResendAvailableAt(now + (Number(data.resendAfterSeconds) || 30) * 1000);
        setFpNow(now);
        setFpStep(2);
        setFpSuccess(
          data.message || `OTP sent from ${companyEmail} to registered email ${maskEmailDisplay(regEmail)}.`
        );
      } else {
        if (res.status === 429 && data.retryAfterSeconds) {
          setFpResendAvailableAt(Date.now() + Number(data.retryAfterSeconds) * 1000);
        }
        setFpError(
          data.message || 'Failed to send Email OTP. Please check server email configuration and try again.'
        );
      }
    } catch {
      setFpError('Unable to reach the Email OTP service right now. Please ensure the server is running.');
    } finally {
      setFpSending(false);
    }
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    await dispatchEmailOtpRequest();
  };

  const handleResendOtp = async () => {
    if (fpSending || fpResendSecondsLeft > 0) return;
    await dispatchEmailOtpRequest();
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setFpError('');
    setFpSuccess('');
    const entered = fpOtpInput.trim();
    if (!/^\d{6}$/.test(entered)) {
      setFpError('Please enter the 6-digit OTP sent to your registered email.');
      return;
    }
    if (fpExpiresAt > 0 && Date.now() > fpExpiresAt) {
      setFpError('OTP has expired. Please click Resend OTP to receive a new code.');
      return;
    }

    setFpVerifying(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: fpUserId.trim(), otp: entered })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.resetToken) {
        setFpResetToken(data.resetToken);
        setFpStep(3);
        setFpSuccess(data.message || 'OTP verified! Enter your new password.');
      } else {
        setFpError(data.message || 'Invalid or expired OTP. Please check your email and try again.');
      }
    } catch {
      setFpError('Unable to verify OTP with server. Please try again.');
    } finally {
      setFpVerifying(false);
    }
  };

  const handleCompleteReset = async (e) => {
    e.preventDefault();
    setFpError('');
    if (!fpResetToken) {
      setFpError('Please verify your OTP before setting a new password.');
      setFpStep(2);
      return;
    }
    if (fpNewPass.trim().length < 4) {
      setFpError('New password must be at least 4 characters.');
      return;
    }
    if (fpNewPass !== fpConfirmPass) {
      setFpError('New Password and Confirm Password do not match.');
      return;
    }

    setFpVerifying(true);
    try {
      const res = await fetch('/api/auth/complete-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: fpUserId.trim(), resetToken: fpResetToken })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFpError(data.message || 'Verification session expired. Please verify OTP again.');
        return;
      }

      onResetPassword?.(fpUserId.trim(), fpNewPass);
      setForgotOpen(false);
      setUsername(fpUserId.trim());
      setPassword('');
      setInfoBanner('Password reset successfully! Please log in with your new password.');
    } catch {
      setFpError('Unable to complete password reset right now. Please try again.');
    } finally {
      setFpVerifying(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setInfoBanner('');
    const cleanInput = username.trim().toLowerCase();
    const matched = (Array.isArray(users) ? users : []).find(
      (u) =>
        (safeText(u.username).trim().toLowerCase() === cleanInput ||
          safeText(u.id).trim().toLowerCase() === cleanInput ||
          safeText(u.fullName).trim().toLowerCase() === cleanInput ||
          safeText(u.email).trim().toLowerCase() === cleanInput ||
          (cleanInput === 'admin' && safeText(u.id).trim().toUpperCase() === 'USER001')) &&
        verifyUserPassword(u, password) &&
        u.status !== 'Inactive'
    );
    if (!matched) {
      setError('Incorrect Password');
      return;
    }
    setError('');
    onLogin(stripUserAuthSecrets(matched));
  };

  return (
    <div className="min-h-[100dvh] flex flex-col justify-between relative overflow-x-hidden bg-slate-950 text-white">
      <video
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 w-full h-full object-cover z-0"
      >
        <source src="/login-bg.mp4" type="video/mp4" />
      </video>

      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-r from-slate-950/80 via-slate-950/45 to-slate-950/60"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-t from-slate-950/75 via-transparent to-slate-950/55"
      />

      <div className="flex-1 min-h-0 w-full max-w-[1340px] mx-auto px-5 sm:px-10 py-4 sm:py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center relative z-10">
        <div className="lg:col-span-7 flex flex-col justify-between lg:h-full py-1 space-y-5">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              {company?.logoDataUrl ? (
                <TransparentLogo
                  src={company.logoDataUrl}
                  alt={safeText(company?.name, 'Nexora Task One')}
                  className="h-12 max-w-[220px] object-contain"
                />
              ) : (
                <NexoraBrandLogo theme="dark" size="lg" />
              )}
            </div>

            <div className="space-y-1.5 pt-1">
              <h1 className="text-3xl sm:text-[42px] xl:text-[45px] font-black tracking-tight text-white leading-[1.1]">
                Welcome to
                <span className="block">
                  Nexora <span className="text-orange-500">Task One</span>
                </span>
              </h1>
              <p className="text-xs sm:text-[13.5px] text-slate-200/90 max-w-[480px] pt-1 leading-relaxed">
                Smart Task &amp; Project Management Platform for Teams, Managers &amp; Enterprises
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-[590px] pt-1">
              <div className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-white/15 px-4 py-3 shadow-lg space-y-1">
                <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-white">
                  <Icon name="tasks" className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Task Assignment &amp; Flow</span>
                </div>
                <p className="text-[11.5px] text-slate-300 leading-snug">
                  Track Open, Processing, Solution Provided &amp; live work timers
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-white/15 px-4 py-3 shadow-lg space-y-1">
                <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-white">
                  <Icon name="activity" className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Reschedule &amp; Deadlines</span>
                </div>
                <p className="text-[11.5px] text-slate-300 leading-snug">
                  Extend tasks in HH:MM format with full deadline audit history
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-white/15 px-4 py-3 shadow-lg space-y-1">
                <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-white">
                  <Icon name="bell" className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Live Bell Notifications</span>
                </div>
                <p className="text-[11.5px] text-slate-300 leading-snug">
                  Instant unread badges with inline Close Task &amp; Reschedule actions
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-white/15 px-4 py-3 shadow-lg space-y-1">
                <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-white">
                  <Icon name="shield" className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Manager &amp; TL Approvals</span>
                </div>
                <p className="text-[11.5px] text-slate-300 leading-snug">
                  Streamlined solution reviews &amp; emergency client site logs
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-white/15 px-4 py-3 shadow-lg space-y-1">
                <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-white">
                  <Icon name="folder" className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Client &amp; Project Master</span>
                </div>
                <p className="text-[11.5px] text-slate-300 leading-snug">
                  Organize clients, multi-country projects &amp; SLA expectations
                </p>
              </div>

              <div className="rounded-2xl bg-slate-900/65 backdrop-blur-md border border-white/15 px-4 py-3 shadow-lg space-y-1">
                <div className="flex items-center gap-2 text-[12.5px] font-extrabold text-white">
                  <Icon name="chart" className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Productivity &amp; Reports</span>
                </div>
                <p className="text-[11.5px] text-slate-300 leading-snug">
                  Live reschedule analytics, employee history &amp; CSV exports
                </p>
              </div>
            </div>
          </div>

          <div className="text-[11.5px] text-slate-300/80 pt-1">
            © {new Date().getFullYear()} Nexora Task One • Enterprise Task &amp; Operations Suite
          </div>
        </div>

        <div className="lg:col-span-5 flex items-center justify-center lg:justify-end">
          <div className="w-full max-w-[405px] rounded-2xl bg-slate-900/88 backdrop-blur-xl border border-white/15 shadow-[0_25px_70px_-15px_rgba(0,0,0,0.8)] p-7 sm:p-8 space-y-4">
            <div className="text-center space-y-1.5">
              <div className="flex justify-center">
                <NexoraBrandLogo theme="dark" size="md" />
              </div>
              <h2 className="text-xl font-extrabold text-white pt-0.5">Sign In</h2>
            </div>

            {error && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs font-semibold text-rose-200"
              >
                {error}
              </div>
            )}

            {infoBanner && (
              <div className="p-2.5 rounded-xl bg-indigo-500/15 border border-indigo-400/40 text-xs font-semibold text-indigo-200">
                {infoBanner}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                  Username / User ID
                </label>
                <div className="relative flex items-center rounded-xl bg-slate-950/65 border border-slate-600/80 focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500/40 transition">
                  <span className="pl-3.5 text-slate-400 shrink-0">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                  </span>
                  <input
                    type="text"
                    required
                    aria-label="User ID"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3 py-2.5 bg-transparent rounded-xl text-[13px] font-medium text-white placeholder-slate-400 focus:outline-none"
                    placeholder="Enter username or user ID"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-200 mb-1.5">
                  Password
                </label>
                <div className="relative flex items-center rounded-xl bg-slate-950/65 border border-slate-600/80 focus-within:border-orange-500 focus-within:ring-1 focus-within:ring-orange-500/40 transition">
                  <span className="pl-3.5 text-slate-400 shrink-0">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    aria-label="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2.5 pr-10 bg-transparent rounded-xl text-[13px] font-medium text-white placeholder-slate-400 focus:outline-none"
                    placeholder="Enter password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((s) => !s)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="pr-3.5 text-slate-300 hover:text-white cursor-pointer shrink-0"
                  >
                    <Icon name={showPass ? 'eyeOff' : 'eye'} className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-0.5">
                <label className="inline-flex items-center gap-2 text-slate-200 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-orange-500 cursor-pointer"
                  />
                  Remember Me
                </label>
                <button
                  type="button"
                  onClick={openForgotModal}
                  className="font-semibold text-slate-300 hover:text-orange-400 hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-[13px] font-extrabold shadow-md cursor-pointer transition"
              >
                Sign In
              </button>
            </form>

            <div className="space-y-2.5 text-center pt-0.5">
              <div className="text-[11.5px] text-slate-300">
                Protected Workspace • <span className="font-bold text-white">Role-Based Access</span>
              </div>
              <div className="flex justify-center">
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-slate-950/75 border border-emerald-500/40 text-[11.5px] font-bold text-emerald-400 shadow-[0_0_14px_rgba(16,185,129,0.2)]">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  Healthy
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {forgotOpen && (
        <div
          onClick={() => setForgotOpen(false)}
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-black text-slate-900">Reset Password via Email OTP</h3>
                <p className="text-[11px] text-slate-500">
                  Step {fpStep} of 3 • Verified against User Management registered email
                </p>
              </div>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            {fpError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                {fpError}
              </div>
            )}

            {fpSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                {fpSuccess}
              </div>
            )}

            {fpStep === 1 && (
              <form onSubmit={handleSendOtp} className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">User ID *</label>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-600">
                      Fixed
                    </span>
                  </div>
                  <input
                    type="text"
                    required
                    readOnly
                    aria-label="Fixed User ID"
                    value={fpUserId}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-700 text-xs font-bold cursor-not-allowed focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Sender Email *
                    </label>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                      From Company Setup
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    aria-label="Sender Email"
                    value={
                      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fpSenderEmail)
                        ? fpSenderEmail
                        : 'No official email configured in Company Setup'
                    }
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold cursor-not-allowed focus:outline-none ${
                      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fpSenderEmail)
                        ? 'border-slate-200 bg-slate-100 text-slate-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Registered Email Address *
                    </label>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700">
                      From User Management
                    </span>
                  </div>
                  <input
                    type="text"
                    readOnly
                    aria-label="Registered Email Address"
                    value={
                      fpRegisteredEmail
                        ? maskEmailDisplay(fpRegisteredEmail)
                        : 'No registered email found in User Management'
                    }
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold cursor-not-allowed focus:outline-none ${
                      fpRegisteredEmail
                        ? 'border-slate-200 bg-slate-100 text-slate-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      fpSending ||
                      !fpRegisteredEmail ||
                      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fpSenderEmail)
                    }
                    className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {fpSending ? 'Sending OTP...' : 'Generate OTP'}
                  </button>
                </div>
              </form>
            )}

            {fpStep === 2 && (
              <form onSubmit={handleVerifyOtp} className="space-y-3.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 space-y-1.5">
                  <div>
                    OTP sent from <strong>{fpSenderEmail || 'Company Setup email'}</strong> to{' '}
                    <strong>{fpMaskedEmail || maskEmailDisplay(fpRegisteredEmail)}</strong> for User ID{' '}
                    <strong>{fpUserId}</strong>.
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                        fpExpirySecondsLeft > 0
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {fpExpirySecondsLeft > 0
                        ? `Expires in ${formatOtpCountdown(fpExpirySecondsLeft)}`
                        : 'OTP Expired — please resend'}
                    </span>
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={fpSending || fpResendSecondsLeft > 0}
                      className="text-[11px] font-extrabold text-violet-700 hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                    >
                      {fpSending
                        ? 'Resending...'
                        : fpResendSecondsLeft > 0
                        ? `Resend OTP (${fpResendSecondsLeft}s)`
                        : 'Resend OTP'}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Enter 6-Digit Email OTP *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={fpOtpInput}
                    onChange={(e) => setFpOtpInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit OTP"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-900 text-sm font-mono font-bold tracking-widest text-center"
                  />
                </div>
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFpStep(1);
                      setFpOtpInput('');
                      setFpResetToken('');
                      setFpError('');
                      setFpSuccess('');
                    }}
                    className="text-xs font-bold text-slate-500 hover:underline cursor-pointer"
                  >
                    ← Back
                  </button>
                  <button
                    type="submit"
                    disabled={fpVerifying || fpExpirySecondsLeft === 0}
                    className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {fpVerifying ? 'Verifying...' : 'Verify OTP'}
                  </button>
                </div>
              </form>
            )}

            {fpStep === 3 && (
              <form onSubmit={handleCompleteReset} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">New Password *</label>
                  <input
                    type="password"
                    required
                    value={fpNewPass}
                    onChange={(e) => setFpNewPass(e.target.value)}
                    placeholder="Enter new password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Confirm Password *
                  </label>
                  <input
                    type="password"
                    required
                    value={fpConfirmPass}
                    onChange={(e) => setFpConfirmPass(e.target.value)}
                    placeholder="Confirm new password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-900 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={fpVerifying}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {fpVerifying ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <footer className="py-2.5 px-6 text-center text-[11.5px] text-slate-400/90 relative z-10">
        © {new Date().getFullYear()} {safeText(company?.name, 'Techconz Nexora Technologies Pvt Ltd')} • All rights reserved
      </footer>
    </div>
  );
}

// ============================================================================
// 6. DASHBOARD VIEW
// ============================================================================
function DashboardView({
  currentUser,
  projects = [],
  tasks = [],
  emergencyTasks = [],
  employees = [],
  nextEmergencyCode = 'EMG-104',
  onCreateEmergencyTask,
  darkMode = false,
  onNavigate
}) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeEmergency = Array.isArray(emergencyTasks) ? emergencyTasks : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];

  const isAdminOrTL = currentUser?.role === 'Admin' || currentUser?.role === 'Manager' || currentUser?.role === 'Team Leader';
  const isEmployee = currentUser?.role === 'Employee';
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [hoveredSlice, setHoveredSlice] = useState(null);
  const [hoveredBarIdx, setHoveredBarIdx] = useState(null);
  const [emergencyModalOpen, setEmergencyModalOpen] = useState(false);

  const [emgProjectId, setEmgProjectId] = useState(safeProjects[0]?.id || '');
  const [emgTitle, setEmgTitle] = useState('');
  const [emgLocation, setEmgLocation] = useState('');
  const [emgStartTime, setEmgStartTime] = useState('10:30');
  const [emgEndTime, setEmgEndTime] = useState('12:00');

  useEffect(() => {
    if (!emgProjectId && safeProjects[0]?.id) {
      setEmgProjectId(safeProjects[0].id);
    }
  }, [safeProjects, emgProjectId]);

  const scopedTasks = useMemo(() => {
    if (isAdminOrTL) return safeTasks;
    return safeTasks.filter(
      (t) =>
        t.assigneeId === currentUser?.employeeId ||
        safeText(t.assigneeName).toLowerCase() === safeText(currentUser?.fullName).toLowerCase()
    );
  }, [safeTasks, isAdminOrTL, currentUser]);

  const filteredTasks = useMemo(() => {
    if (statusFilter === 'ALL') return scopedTasks;
    return scopedTasks.filter((t) => t.status === statusFilter);
  }, [scopedTasks, statusFilter]);

  const counts = useMemo(() => {
    return {
      total: scopedTasks.length,
      assigned: scopedTasks.filter((t) => t.status === 'Assigned').length,
      open: scopedTasks.filter((t) => t.status === 'Open').length,
      processing: scopedTasks.filter((t) => t.status === 'Processing').length,
      solution: scopedTasks.filter((t) => t.status === 'Solution Provided').length,
      closed: scopedTasks.filter((t) => t.status === 'Close').length,
      emergencyPending: safeEmergency.filter((e) => safeText(e.approvalStatus).includes('Pending')).length,
      emergencyApproved: safeEmergency.filter((e) => e.approvalStatus === 'Approved').length
    };
  }, [scopedTasks, safeEmergency]);

  const statusSegments = useMemo(() => {
    const items = [
      { key: 'Assigned', label: 'Assigned', count: counts.assigned, color: '#64748b' },
      { key: 'Open', label: 'Open', count: counts.open, color: '#0284c7' },
      { key: 'Processing', label: 'Processing', count: counts.processing, color: '#4f46e5' },
      { key: 'Solution Provided', label: 'Solution Provided', count: counts.solution, color: '#d97706' },
      { key: 'Close', label: 'Closed', count: counts.closed, color: '#059669' }
    ];
    const total = Math.max(1, items.reduce((acc, s) => acc + s.count, 0));
    let cumulativePct = 0;
    return items.map((seg) => {
      const pct = (seg.count / total) * 100;
      const startPct = cumulativePct;
      cumulativePct += pct;
      return { ...seg, pct: Math.round(pct), startPct, rawPct: pct };
    });
  }, [counts]);

  const projectProgressData = useMemo(() => {
    return safeProjects.map((proj) => {
      const pTasks = scopedTasks.filter((t) => t.projectId === proj.id);
      const closed = pTasks.filter((t) => t.status === 'Close').length;
      const solution = pTasks.filter((t) => t.status === 'Solution Provided').length;
      const active = pTasks.filter((t) => ['Assigned', 'Open', 'Processing'].includes(t.status)).length;
      const total = pTasks.length;
      const completionRate = total > 0 ? Math.round(((closed + solution * 0.75) / total) * 100) : 0;
      return {
        id: proj.id,
        code: safeText(proj.code),
        name: safeText(proj.name),
        total,
        closed,
        solution,
        active,
        completionRate
      };
    });
  }, [safeProjects, scopedTasks]);

  const workloadHoursData = useMemo(() => {
    if (isAdminOrTL) {
      return safeEmployees
        .map((emp) => {
          const eTasks = scopedTasks.filter(
            (t) =>
              t.assigneeId === emp.id ||
              safeText(t.assigneeName).toLowerCase() === safeText(emp.name).toLowerCase()
          );
          const expMins = eTasks.reduce((sum, t) => sum + durationToMinutes(t.expectedTime), 0);
          const doneMins = eTasks.reduce((sum, t) => sum + durationToMinutes(t.workDoneTime), 0);
          return {
            id: emp.id,
            label: safeText(emp.name).split(' ')[0] || 'Staff',
            fullName: safeText(emp.name),
            taskCount: eTasks.length,
            expHours: Number((expMins / 60).toFixed(2)),
            doneHours: Number((doneMins / 60).toFixed(2)),
            isOvertime: doneMins > expMins && expMins > 0
          };
        })
        .filter((item) => item.taskCount > 0);
    }
    return scopedTasks.map((t) => {
      const expMins = durationToMinutes(t.expectedTime);
      const doneMins = durationToMinutes(t.workDoneTime);
      return {
        id: t.id,
        label: safeText(t.code),
        fullName: safeText(t.title),
        taskCount: 1,
        expHours: Number((expMins / 60).toFixed(2)),
        doneHours: Number((doneMins / 60).toFixed(2)),
        isOvertime: doneMins > expMins && expMins > 0
      };
    });
  }, [isAdminOrTL, safeEmployees, scopedTasks]);

  const maxChartHours = useMemo(() => {
    const peak = workloadHoursData.reduce((m, d) => Math.max(m, d.expHours, d.doneHours), 1);
    return Math.ceil(peak);
  }, [workloadHoursData]);

  const priorityStats = useMemo(() => {
    const total = Math.max(1, scopedTasks.length);
    return [
      {
        label: 'High Priority',
        count: scopedTasks.filter((t) => t.priority === 'High').length,
        barClass: 'bg-rose-500',
        textClass: 'text-rose-600',
        pct: Math.round((scopedTasks.filter((t) => t.priority === 'High').length / total) * 100)
      },
      {
        label: 'Medium Priority',
        count: scopedTasks.filter((t) => t.priority === 'Medium').length,
        barClass: 'bg-amber-500',
        textClass: 'text-amber-600',
        pct: Math.round((scopedTasks.filter((t) => t.priority === 'Medium').length / total) * 100)
      },
      {
        label: 'Low Priority',
        count: scopedTasks.filter((t) => t.priority === 'Low').length,
        barClass: 'bg-emerald-500',
        textClass: 'text-emerald-600',
        pct: Math.round((scopedTasks.filter((t) => t.priority === 'Low').length / total) * 100)
      }
    ];
  }, [scopedTasks]);

  const handleQuickEmergencySubmit = (e) => {
    e.preventDefault();
    if (!emgTitle.trim()) return;
    const proj = safeProjects.find((p) => p.id === emgProjectId) || safeProjects[0];
    const empRecord = safeEmployees.find(
      (emp) =>
        emp.id === currentUser?.employeeId ||
        safeText(emp.name).toLowerCase() === safeText(currentUser?.fullName).toLowerCase()
    );

    onCreateEmergencyTask?.({
      projectId: proj?.id || '',
      projectName: proj ? `${safeText(proj.code)} • ${safeText(proj.name)}` : 'General Client Site',
      title: emgTitle.trim(),
      clientLocation: emgLocation.trim() || 'Client Site',
      employeeId: empRecord?.id || currentUser?.employeeId || 'EMP-102',
      employeeName: empRecord?.name || currentUser?.fullName || 'Employee',
      managerId: proj?.projectManagerId || 'EMP-101',
      managerName: proj?.projectManagerName || 'Karthik Subramanian',
      startTime: emgStartTime,
      endTime: emgEndTime,
      workStatus: 'In Progress',
      approvalStatus: 'Pending TL Approval',
      createdAt: formatClockNow()
    });

    setEmgTitle('');
    setEmgLocation('');
    setEmergencyModalOpen(false);
  };

  const safeTotalTasks = Math.max(1, counts.total);
  const kpiCards = [
    {
      key: 'ALL',
      label: 'Total Tasks',
      value: counts.total,
      icon: 'tasks',
      trend: `${Math.round(((counts.closed + counts.solution) / safeTotalTasks) * 100)}% progress`,
      accentHex: 'var(--tf-primary, #4f46e5)',
      iconStyle: { background: 'linear-gradient(135deg, var(--tf-primary, #4f46e5), var(--tf-secondary, #0d9488))' },
      cardClass: darkMode
        ? 'bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/50 border-slate-700/80 text-slate-100'
        : 'bg-gradient-to-br from-white via-indigo-50/45 to-sky-50/75 border-slate-200/85 text-slate-900',
      waveColor: '#3b82f6',
      wavePath: 'M0,26 C28,22 44,12 72,15 C100,18 118,8 148,12 C175,16 196,6 220,9 L220,38 L0,38 Z'
    },
    {
      key: 'Open',
      label: 'Open',
      value: counts.open,
      icon: 'folder',
      trend: `${Math.round((counts.open / safeTotalTasks) * 100)}% of total`,
      accentHex: '#059669',
      iconStyle: { background: 'linear-gradient(135deg, #10b981, #0d9488)' },
      cardClass: darkMode
        ? 'bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/45 border-slate-700/80 text-slate-100'
        : 'bg-gradient-to-br from-white via-emerald-50/45 to-teal-50/70 border-emerald-200/70 text-slate-900',
      waveColor: '#10b981',
      wavePath: 'M0,29 C30,27 52,18 82,21 C110,24 134,12 162,15 C188,18 202,9 220,12 L220,38 L0,38 Z'
    },
    {
      key: 'Processing',
      label: 'Processing',
      value: counts.processing,
      icon: 'activity',
      trend: `${Math.round((counts.processing / safeTotalTasks) * 100)}% active`,
      accentHex: '#7c3aed',
      iconStyle: { background: 'linear-gradient(135deg, #8b5cf6, #6366f1)' },
      cardClass: darkMode
        ? 'bg-gradient-to-br from-slate-900 via-slate-900 to-violet-950/45 border-slate-700/80 text-slate-100'
        : 'bg-gradient-to-br from-white via-violet-50/45 to-indigo-50/70 border-violet-200/70 text-slate-900',
      waveColor: '#8b5cf6',
      wavePath: 'M0,25 C34,28 58,15 88,19 C116,23 140,14 168,17 C194,20 206,11 220,14 L220,38 L0,38 Z'
    },
    {
      key: 'Solution Provided',
      label: 'Solution Provided',
      value: counts.solution,
      icon: 'alert',
      trend: `${Math.round((counts.solution / safeTotalTasks) * 100)}% awaiting close`,
      accentHex: '#d97706',
      iconStyle: { background: 'linear-gradient(135deg, #f59e0b, #ea580c)' },
      cardClass: darkMode
        ? 'bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/45 border-slate-700/80 text-slate-100'
        : 'bg-gradient-to-br from-white via-amber-50/50 to-orange-50/70 border-amber-200/70 text-slate-900',
      waveColor: '#f59e0b',
      wavePath: 'M0,28 C28,23 56,25 84,16 C112,8 142,20 172,14 C194,10 208,14 220,10 L220,38 L0,38 Z'
    },
    {
      key: 'Close',
      label: 'Closed',
      value: counts.closed,
      icon: 'chart',
      trend: `${Math.round((counts.closed / safeTotalTasks) * 100)}% closed`,
      accentHex: '#16a34a',
      iconStyle: { background: 'linear-gradient(135deg, #22c55e, #059669)' },
      cardClass: darkMode
        ? 'bg-gradient-to-br from-slate-900 via-slate-900 to-green-950/45 border-slate-700/80 text-slate-100'
        : 'bg-gradient-to-br from-white via-emerald-50/45 to-green-50/75 border-emerald-200/75 text-slate-900',
      waveColor: '#22c55e',
      wavePath: 'M0,30 C36,27 64,22 92,16 C122,10 148,18 176,10 C196,5 208,7 220,5 L220,38 L0,38 Z'
    }
  ];

  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100 shadow-sm'
    : 'bg-white border-slate-200/85 text-slate-900 shadow-xs';

  const donutRadius = 54;
  const donutCircumference = 2 * Math.PI * donutRadius;

  return (
    <div className="space-y-4 relative pb-6">
      <div
        style={{
          background:
            'linear-gradient(122deg, #071326 0%, #0d1f3c 38%, var(--tf-primary, #4f46e5) 84%, var(--tf-secondary, #0d9488) 120%)'
        }}
        className="rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 text-white shadow-lg relative overflow-hidden flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 800 180"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full opacity-25"
        >
          <path
            d="M0,130 C160,65 320,165 520,85 C640,35 730,75 800,30 L800,180 L0,180 Z"
            fill="rgba(255,255,255,0.12)"
          />
          <path
            d="M280,180 C430,95 570,135 800,55 L800,180 Z"
            fill="rgba(255,255,255,0.08)"
          />
        </svg>

        <div className="space-y-1 relative z-10 flex-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/12 backdrop-blur-md border border-white/15 text-[9.5px] font-extrabold uppercase tracking-wider text-amber-300">
            <span className="w-3.5 h-3.5 rounded-full bg-amber-400/20 flex items-center justify-center text-amber-300">
              ★
            </span>
            <span>{safeText(currentUser?.role)} Workspace</span>
          </div>
          <h2 className="text-lg sm:text-[22px] xl:text-[24px] font-black tracking-tight leading-tight">
            Welcome back,{' '}
            <span className="text-sky-300">{safeText(currentUser?.fullName)}!</span>
          </h2>
          <p className="text-[11px] text-slate-200/90 leading-snug">
            Manage your tasks, track progress and achieve more efficiently •{' '}
            <span className="font-bold text-white">{safeProjects.length} active projects</span> •{' '}
            <span className="font-bold text-amber-200">
              {counts.emergencyPending} emergency approval(s) pending
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 relative z-10 shrink-0">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate?.('tasks')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-900 text-[11px] font-extrabold shadow-md cursor-pointer transition whitespace-nowrap"
            >
              <Icon name="dashboard" className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>Open Task Board</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('emergency')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700 text-white text-[11px] font-extrabold shadow-md cursor-pointer transition whitespace-nowrap"
            >
              <Icon name="alert" className="w-3.5 h-3.5 shrink-0" />
              <span>Emergency Tasks ({safeEmergency.length})</span>
            </button>
          </div>

          <div
            aria-hidden="true"
            className="hidden xl:flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 shrink-0"
          >
            <div className="flex items-end gap-1 h-7">
              <span className="w-1.5 h-2.5 rounded-t bg-sky-300/70" />
              <span className="w-1.5 h-4 rounded-t bg-sky-300/85" />
              <span className="w-1.5 h-3.5 rounded-t bg-emerald-300/85" />
              <span className="w-1.5 h-6 rounded-t bg-amber-300" />
            </div>
            <div className="text-[9.5px] leading-tight text-white/90 font-bold">
              <div>Nexora</div>
              <div className="text-orange-300 font-black">Task One</div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5">
        {kpiCards.map((card) => {
          const selected = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(card.key)}
              style={
                selected
                  ? { boxShadow: '0 0 0 2px var(--tf-primary, #4f46e5)' }
                  : undefined
              }
              className={`rounded-2xl pt-3 px-3 xl:px-3.5 pb-0 text-left border transition-all duration-200 cursor-pointer relative overflow-hidden shadow-xs hover:-translate-y-0.5 hover:shadow-md ${card.cardClass}`}
            >
              <div className="flex items-start gap-2 xl:gap-2.5 relative z-10">
                <div
                  style={card.iconStyle}
                  className="w-8 h-8 xl:w-9 xl:h-9 rounded-xl text-white flex items-center justify-center shadow-sm shrink-0"
                >
                  <Icon name={card.icon} className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className={`text-[10px] xl:text-[10.5px] font-bold leading-tight ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                    {card.label}
                  </div>
                  <div className="text-xl font-black leading-tight mt-0.5">{card.value}</div>
                </div>
              </div>

              <div className="relative z-10 pt-2.5 pb-2 flex items-center justify-between">
                <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">
                  ↑ {card.trend}
                </span>
              </div>

              <svg
                aria-hidden="true"
                viewBox="0 0 220 38"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-7 opacity-25"
              >
                <path d={card.wavePath} fill={card.waveColor} />
              </svg>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`lg:col-span-5 rounded-2xl p-4 border flex flex-col justify-between gap-3 ${cardSurface}`}>
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <div
                style={{
                  backgroundColor: 'var(--tf-primary-soft, #eef2ff)',
                  color: 'var(--tf-primary, #4f46e5)'
                }}
                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              >
                <Icon name="chart" className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[13px] font-extrabold truncate">Task Status Distribution</h3>
                <p className="text-[10.5px] text-slate-500 truncate">Click a slice or status to filter deliverables</p>
              </div>
            </div>
            {statusFilter !== 'ALL' ? (
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                style={{ color: 'var(--tf-primary, #4f46e5)' }}
                className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10.5px] font-bold hover:underline cursor-pointer shrink-0"
              >
                Show All
              </button>
            ) : (
              <span className="px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-500 shrink-0">
                All Tasks
              </span>
            )}
          </div>

          <div className="flex-1 py-0.5 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center justify-around gap-3.5">
            <div className="relative w-36 h-36 xl:w-[156px] xl:h-[156px] shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90 drop-shadow-xs">
                <circle
                  cx="70"
                  cy="70"
                  r={donutRadius}
                  fill="transparent"
                  stroke={darkMode ? '#1e293b' : '#f1f5f9'}
                  strokeWidth="17"
                />
                {statusSegments.map((seg) => {
                  if (seg.rawPct <= 0) return null;
                  const dashLength = (seg.rawPct / 100) * donutCircumference;
                  const dashOffset = -((seg.startPct / 100) * donutCircumference);
                  const isHighlighted = hoveredSlice === seg.key || statusFilter === seg.key;
                  return (
                    <circle
                      key={seg.key}
                      cx="70"
                      cy="70"
                      r={donutRadius}
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth={isHighlighted ? '20' : '17'}
                      strokeDasharray={`${Math.max(0, dashLength - 1.5)} ${donutCircumference}`}
                      strokeDashoffset={dashOffset}
                      onMouseEnter={() => setHoveredSlice(seg.key)}
                      onMouseLeave={() => setHoveredSlice(null)}
                      onClick={() => setStatusFilter((prev) => (prev === seg.key ? 'ALL' : seg.key))}
                      className="transition-all duration-200 cursor-pointer"
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-xl font-black leading-none">
                  {hoveredSlice
                    ? statusSegments.find((s) => s.key === hoveredSlice)?.count ?? counts.total
                    : counts.total}
                </span>
                <span className="text-[9.5px] font-bold text-slate-400 uppercase mt-1 max-w-[74px] truncate">
                  {safeText(hoveredSlice, 'Total Tasks')}
                </span>
              </div>
            </div>

            <div className="w-full space-y-1">
              {statusSegments.map((seg) => {
                const active = statusFilter === seg.key;
                return (
                  <button
                    key={seg.key}
                    type="button"
                    onMouseEnter={() => setHoveredSlice(seg.key)}
                    onMouseLeave={() => setHoveredSlice(null)}
                    onClick={() => setStatusFilter((prev) => (prev === seg.key ? 'ALL' : seg.key))}
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--tf-primary-soft, #eef2ff)',
                            color: 'var(--tf-primary, #4f46e5)'
                          }
                        : undefined
                    }
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl text-[11px] transition cursor-pointer ${
                      active
                        ? 'font-extrabold ring-1 ring-indigo-300'
                        : darkMode
                        ? 'hover:bg-slate-800 text-slate-300'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-bold min-w-0">
                      <span
                        style={{ backgroundColor: seg.color }}
                        className="w-2 h-2 rounded-full shrink-0"
                      />
                      <span className="truncate">{seg.label}</span>
                    </span>
                    <span className="font-mono font-extrabold shrink-0">
                      {seg.count}{' '}
                      <span className="text-[10px] font-semibold text-slate-400">({seg.pct}%)</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-center">
            <div className="px-2 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="text-[10px] font-bold text-slate-500">In Pipeline</div>
              <div style={{ color: 'var(--tf-primary, #4f46e5)' }} className="text-[13px] font-black mt-0.5">
                {counts.assigned + counts.open + counts.processing}
              </div>
            </div>
            <div className="px-2 py-1.5 rounded-xl bg-amber-50/75 dark:bg-amber-950/30">
              <div className="text-[10px] font-bold text-amber-700">Awaiting Close</div>
              <div className="text-[13px] font-black text-amber-700 mt-0.5">{counts.solution}</div>
            </div>
            <div className="px-2 py-1.5 rounded-xl bg-emerald-50/75 dark:bg-emerald-950/30">
              <div className="text-[10px] font-bold text-emerald-700">Completion</div>
              <div className="text-[13px] font-black text-emerald-700 mt-0.5">
                {counts.total > 0 ? Math.round(((counts.closed + counts.solution) / counts.total) * 100) : 0}%
              </div>
            </div>
          </div>
        </div>

        <div className={`lg:col-span-7 rounded-2xl p-4 border flex flex-col justify-between ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 min-w-0">
              <div
                style={{
                  backgroundColor: 'var(--tf-primary-soft, #eef2ff)',
                  color: 'var(--tf-primary, #4f46e5)'
                }}
                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
              >
                <Icon name="folder" className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[13px] font-extrabold truncate">Project Progress &amp; Deliverable Breakdown</h3>
                <p className="text-[10.5px] text-slate-500 truncate">Completion index across active client engagements</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 text-[10px] font-bold text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> Closed
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" /> Solution
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  style={{ backgroundColor: 'var(--tf-primary, #4f46e5)' }}
                  className="w-2 h-2 rounded-full"
                />{' '}
                Active
              </span>
            </div>
          </div>

          <div className="space-y-2.5 pt-3 flex-1 max-h-[300px] overflow-y-auto overflow-x-hidden pr-1">
            {projectProgressData.map((proj) => {
              const totalSafe = Math.max(1, proj.total);
              const closedPct = (proj.closed / totalSafe) * 100;
              const solPct = (proj.solution / totalSafe) * 100;
              const actPct = (proj.active / totalSafe) * 100;
              return (
                <div
                  key={proj.id}
                  className="space-y-1 p-1.5 rounded-xl hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <div className="truncate">
                      <span
                        style={{ color: 'var(--tf-primary, #4f46e5)' }}
                        className="font-mono font-extrabold mr-1.5"
                      >
                        {proj.code}
                      </span>
                      <span className="font-bold">{proj.name}</span>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                      <span className="text-[10.5px] text-slate-400 font-semibold">
                        {proj.closed + proj.solution}/{proj.total} done
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-black min-w-[38px] text-center">
                        {proj.completionRate}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex shadow-inner">
                    {proj.total > 0 && (
                      <>
                        <div style={{ width: `${closedPct}%` }} className="bg-emerald-500 h-full transition-all duration-300" />
                        <div style={{ width: `${solPct}%` }} className="bg-amber-500 h-full transition-all duration-300" />
                        <div
                          style={{
                            width: `${actPct}%`,
                            backgroundColor: 'var(--tf-primary, #4f46e5)'
                          }}
                          className="h-full transition-all duration-300"
                        />
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`lg:col-span-7 rounded-2xl p-4 border flex flex-col justify-between ${cardSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-[13px] font-extrabold">
                {isAdminOrTL ? 'Team Workload & SLA Hours' : 'My Expected vs Work Done Hours'}
              </h3>
              <p className="text-[10.5px] text-slate-500">
                Comparing Expected Hours vs actual Work Done Hours (Rose = Exceeded Expected)
              </p>
            </div>
            <div className="flex items-center gap-2.5 text-[10px] font-bold text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span
                  style={{ backgroundColor: 'var(--tf-primary, #4f46e5)' }}
                  className="w-2 h-2 rounded-xs"
                />{' '}
                Expected Hrs
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-emerald-500" /> On-Time Work
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-rose-500" /> Overtime
              </span>
            </div>
          </div>

          {workloadHoursData.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No task hours logged yet.</div>
          ) : (
            <div className="pt-4 overflow-x-auto">
              <div className="min-w-[320px]">
                <div className="h-36 flex items-end justify-around gap-2.5 px-2 border-b border-slate-200/80 dark:border-slate-800 pb-1.5 relative">
                  {workloadHoursData.map((bar, idx) => {
                    const expPct = Math.max(8, Math.round((bar.expHours / maxChartHours) * 100));
                    const donePct =
                      bar.doneHours > 0
                        ? Math.max(8, Math.round((bar.doneHours / maxChartHours) * 100))
                        : 4;
                    const isHovered = hoveredBarIdx === idx;
                    return (
                      <div
                        key={bar.id}
                        onMouseEnter={() => setHoveredBarIdx(idx)}
                        onMouseLeave={() => setHoveredBarIdx(null)}
                        className="flex-1 max-w-[70px] h-full flex flex-col justify-end items-center relative group cursor-pointer"
                      >
                        {isHovered && (
                          <div className="absolute -top-11 z-20 px-2 py-1 rounded-xl bg-slate-900 text-white text-[10px] font-bold shadow-lg whitespace-nowrap pointer-events-none">
                            <div>{bar.fullName}</div>
                            <div className="text-sky-300">
                              Exp: {bar.expHours}h • Done: {bar.doneHours}h
                            </div>
                          </div>
                        )}
                        <div className="w-full h-28 flex items-end justify-center gap-1">
                          <div
                            style={{
                              height: `${expPct}%`,
                              backgroundColor: 'var(--tf-primary, #4f46e5)'
                            }}
                            className="w-3.5 sm:w-4 rounded-t-md opacity-90 group-hover:opacity-100 transition-all duration-300"
                          />
                          <div
                            style={{ height: `${donePct}%` }}
                            className={`w-3.5 sm:w-4 rounded-t-md transition-all duration-300 ${
                              bar.doneHours === 0
                                ? 'bg-slate-200 dark:bg-slate-700'
                                : bar.isOvertime
                                ? 'bg-rose-500 group-hover:bg-rose-600'
                                : 'bg-emerald-500 group-hover:bg-emerald-600'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-around gap-2.5 px-2 pt-1.5">
                  {workloadHoursData.map((bar) => (
                    <div key={bar.id} className="flex-1 max-w-[70px] text-center">
                      <div className="text-[10.5px] font-extrabold truncate">{bar.label}</div>
                      <div className="text-[9.5px] text-slate-400 font-semibold">
                        {bar.expHours}h / {bar.doneHours}h
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className={`lg:col-span-5 rounded-2xl p-4 border flex flex-col justify-between space-y-3 ${cardSurface}`}>
          <div>
            <h3 className="text-[13px] font-extrabold">Priority &amp; Emergency Pulse</h3>
            <p className="text-[10.5px] text-slate-500">Task urgency distribution &amp; live client-site approvals</p>
          </div>

          <div className="space-y-2.5">
            {priorityStats.map((p) => (
              <div key={p.label} className="space-y-1">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="font-bold">{p.label}</span>
                  <span className={`font-extrabold ${p.textClass}`}>
                    {p.count} ({p.pct}%)
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${p.pct}%` }}
                    className={`h-full rounded-full transition-all duration-300 ${p.barClass}`}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onNavigate?.('emergency')}
              className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-left hover:bg-amber-100/70 transition cursor-pointer"
            >
              <div className="text-[9.5px] font-extrabold uppercase text-amber-700 dark:text-amber-300">Pending TL</div>
              <div className="text-lg font-black text-amber-900 dark:text-amber-100 mt-0.5">{counts.emergencyPending}</div>
              <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">Emergency Logs</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('emergency')}
              className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 text-left hover:bg-emerald-100/70 transition cursor-pointer"
            >
              <div className="text-[9.5px] font-extrabold uppercase text-emerald-700 dark:text-emerald-300">Approved</div>
              <div className="text-lg font-black text-emerald-900 dark:text-emerald-100 mt-0.5">{counts.emergencyApproved}</div>
              <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Emergency Logs</div>
            </button>
          </div>
        </div>
      </div>

      <div className={`rounded-2xl border overflow-hidden ${cardSurface}`}>
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-extrabold">
            <span
              style={{
                backgroundColor: 'var(--tf-primary-soft, #eef2ff)',
                color: 'var(--tf-primary, #4f46e5)'
              }}
              className="w-6 h-6 rounded-lg flex items-center justify-center"
            >
              <Icon name="tasks" className="w-3.5 h-3.5" />
            </span>
            <span>
              {statusFilter === 'ALL' ? 'Recent Deliverables' : `${statusFilter} Deliverables`} ({filteredTasks.length})
            </span>
          </div>
          {statusFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              style={{ color: 'var(--tf-primary, #4f46e5)' }}
              className="text-[11px] font-bold hover:underline cursor-pointer"
            >
              Reset Filter
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11.5px]">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase font-bold border-b border-slate-100 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2.5">Task ID</th>
                <th className="px-4 py-2.5">Deliverable</th>
                <th className="px-4 py-2.5">Assignee</th>
                <th className="px-4 py-2.5">Expected</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredTasks.slice(0, 6).map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                  <td style={{ color: 'var(--tf-primary, #4f46e5)' }} className="px-4 py-2.5 font-mono font-bold whitespace-nowrap">
                    {safeText(t.code)}
                  </td>
                  <td className="px-4 py-2.5 font-bold">{safeText(t.title)}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">{safeText(t.assigneeName)}</td>
                  <td className="px-4 py-2.5 font-semibold whitespace-nowrap">{formatDurationLabel(t.expectedTime)}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={t.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {isEmployee && (
        <button
          type="button"
          onClick={() => setEmergencyModalOpen(true)}
          className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[11.5px] font-extrabold shadow-xl cursor-pointer transition"
        >
          <Icon name="alert" className="w-3.5 h-3.5" />
          <span>Emergency Task</span>
        </button>
      )}

      {isEmployee && emergencyModalOpen && (
        <div
          onClick={() => setEmergencyModalOpen(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white text-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  New Emergency Task ({safeText(nextEmergencyCode)})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Start urgent client work immediately and notify Team Leader.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEmergencyModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleQuickEmergencySubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Project</label>
                <select
                  value={emgProjectId}
                  onChange={(e) => setEmgProjectId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  {safeProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {safeText(p.code)} • {safeText(p.name)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Emergency Task Title *</label>
                <input
                  type="text"
                  required
                  value={emgTitle}
                  onChange={(e) => setEmgTitle(e.target.value)}
                  placeholder="e.g., Client Gate Billing Fix"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Client Site / Location *</label>
                <input
                  type="text"
                  required
                  value={emgLocation}
                  onChange={(e) => setEmgLocation(e.target.value)}
                  placeholder="e.g., Client Plant - Coimbatore"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Start Time</label>
                  <input
                    type="time"
                    value={emgStartTime}
                    onChange={(e) => setEmgStartTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">End Time</label>
                  <input
                    type="time"
                    value={emgEndTime}
                    onChange={(e) => setEmgEndTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEmergencyModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                >
                  Create &amp; Notify TL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 7. COMPANY SETUP VIEW
// ============================================================================
function CompanySetupView({
  company,
  onSaveCompany,
  departments = [],
  onCreateDepartment,
  onUpdateDepartment,
  onDeleteDepartment,
  domains = DEFAULT_DOMAINS,
  onCreateDomain,
  onUpdateDomain,
  onDeleteDomain,
  employees = [],
  nextEmployeeCode,
  onCreateEmployee,
  onUpdateEmployee,
  onDeleteEmployee,
  serials,
  onSaveSerials
}) {
  const safeDepartments = Array.isArray(departments) ? departments : [];
  const safeDomains = Array.isArray(domains) ? domains : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];

  const [subTab, setSubTab] = useState('hub');
  const [companyForm, setCompanyForm] = useState(company || DEFAULT_COMPANY);
  const [isEditingCompany, setIsEditingCompany] = useState(false);
  const [savedBanner, setSavedBanner] = useState('');
  const logoInputRef = useRef(null);

  const [domainModalOpen, setDomainModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState(null);
  const [domainName, setDomainName] = useState('');
  const [domainActive, setDomainActive] = useState(true);

  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState(null);
  const [deptName, setDeptName] = useState('');
  const [deptHead, setDeptHead] = useState('');
  const [deptStatus, setDeptStatus] = useState('Active');

  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState(null);
  const [empName, setEmpName] = useState('');
  const [empDesignation, setEmpDesignation] = useState('');
  const [empDept, setEmpDept] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empStatus, setEmpStatus] = useState('Active');

  const [serialForm, setSerialForm] = useState(serials || DEFAULT_SERIALS);

  useEffect(() => {
    if (!isEditingCompany) {
      setCompanyForm(company || DEFAULT_COMPANY);
    }
  }, [company, isEditingCompany]);

  const flashSaved = (msg) => {
    setSavedBanner(safeText(msg));
    setTimeout(() => setSavedBanner(''), 2500);
  };

  const nextDomainId = useMemo(() => {
    const nums = safeDomains
      .map((d) => parseInt(safeText(d.id).replace(/\D/g, ''), 10) || 0)
      .filter((n) => n > 0);
    const nextNum = (nums.length > 0 ? Math.max(...nums) : 0) + 1;
    return `DOM${String(nextNum).padStart(3, '0')}`;
  }, [safeDomains]);

  const openAddDomain = () => {
    setEditingDomain(null);
    setDomainName('');
    setDomainActive(true);
    setDomainModalOpen(true);
  };

  const openEditDomain = (dom) => {
    setEditingDomain(dom);
    setDomainName(safeText(dom.name));
    setDomainActive((dom.status || 'Active') === 'Active');
    setDomainModalOpen(true);
  };

  const handleSaveDomain = (e) => {
    e.preventDefault();
    if (!domainName.trim()) return;
    const payload = {
      name: domainName.trim(),
      status: domainActive ? 'Active' : 'Inactive'
    };
    if (editingDomain) {
      onUpdateDomain?.(editingDomain.id, payload);
      flashSaved('Domain updated!');
    } else {
      onCreateDomain?.({ id: nextDomainId, ...payload });
      flashSaved('Domain added!');
    }
    setDomainModalOpen(false);
  };

  if (subTab === 'hub') {
    const activeDomainsCount = safeDomains.filter((d) => (d.status || 'Active') === 'Active').length;
    return (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs">
          <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">Company Setup &amp; Masters</h2>
          <p className="text-[11.5px] text-slate-500 mt-0.5">
            Configure organization profile, business domains, departments, employees, and document numbering.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-3.5">
          {[
            {
              key: 'company',
              title: 'Company Profile',
              desc: safeText(company?.name),
              count: 'Active',
              icon: 'building'
            },
            {
              key: 'domains',
              title: 'Domains',
              desc: 'Project & client business domains',
              count: activeDomainsCount,
              icon: 'domain'
            },
            {
              key: 'departments',
              title: 'Departments',
              desc: 'Business units & practice heads',
              count: safeDepartments.length,
              icon: 'folder'
            },
            {
              key: 'employees',
              title: 'Employee Master',
              desc: 'Engineers, leads & team leaders',
              count: safeEmployees.length,
              icon: 'users'
            },
            {
              key: 'serials',
              title: 'Document Numbering',
              desc: 'Auto prefixes & sequence counters',
              count: '5 Rules',
              icon: 'hash'
            }
          ].map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                if (card.key === 'company') setIsEditingCompany(false);
                setSubTab(card.key);
              }}
              className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs hover:border-indigo-500 hover:shadow-md transition text-left flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center justify-between w-full">
                <div
                  style={{
                    backgroundColor: 'var(--tf-primary-soft)',
                    color: 'var(--tf-primary)'
                  }}
                  className="p-2 rounded-xl"
                >
                  <Icon name={card.icon} className="w-4 h-4" />
                </div>
                <span style={{ color: 'var(--tf-primary)' }} className="text-[13px] font-black">
                  {safeText(card.count)}
                </span>
              </div>
              <div>
                <h3 className="text-[13px] font-extrabold text-slate-900">{card.title}</h3>
                <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{card.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setIsEditingCompany(false);
              setSubTab('hub');
            }}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
          >
            <Icon name="arrowLeft" className="w-4 h-4" />
          </button>
          <h2 className="text-base font-extrabold text-slate-900">
            {subTab === 'company' && 'Company Profile'}
            {subTab === 'domains' && 'Domains Master'}
            {subTab === 'departments' && 'Departments Master'}
            {subTab === 'employees' && 'Employee Master'}
            {subTab === 'serials' && 'Document Numbering Rules'}
          </h2>
        </div>

        <div className="flex items-center gap-2.5">
          {subTab === 'company' && (
            <button
              type="button"
              onClick={() => {
                if (isEditingCompany) {
                  setCompanyForm(company);
                  setIsEditingCompany(false);
                } else {
                  setCompanyForm(company);
                  setIsEditingCompany(true);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition border ${
                isEditingCompany
                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
              }`}
            >
              <Icon name={isEditingCompany ? 'x' : 'edit'} className="w-3.5 h-3.5" />
              {isEditingCompany ? 'Editing' : 'Edit'}
            </button>
          )}

          {subTab === 'domains' && (
            <button
              type="button"
              onClick={openAddDomain}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-extrabold cursor-pointer shadow-xs"
            >
              <Icon name="plus" className="w-4 h-4" />
              Add Domain
            </button>
          )}

          {savedBanner && (
            <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
              {savedBanner}
            </span>
          )}
        </div>
      </div>

      {subTab === 'company' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isEditingCompany) return;
            onSaveCompany?.(companyForm);
            setIsEditingCompany(false);
            flashSaved('Company profile saved!');
          }}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3.5"
        >
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-44 h-14 rounded-xl bg-slate-900 border border-slate-700/60 flex items-center justify-center px-3 py-1.5 overflow-hidden">
                {(isEditingCompany ? companyForm.logoDataUrl : company?.logoDataUrl) ? (
                  <TransparentLogo
                    src={isEditingCompany ? companyForm.logoDataUrl : company.logoDataUrl}
                    alt="Logo Preview"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <NexoraBrandLogo theme="dark" size="sm" />
                )}
              </div>
              <div>
                <div className="text-xs font-extrabold text-slate-900">Company Brand Logo</div>
                <div className="text-[11px] text-slate-500">Default animated Nexora Task One logo or custom upload</div>
              </div>
            </div>

            {isEditingCompany && (
              <div className="flex items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      processAndTrimLogo(String(ev.target?.result || ''), (trimmed) => {
                        setCompanyForm((prev) => ({ ...prev, logoDataUrl: trimmed }));
                      });
                    };
                    reader.readAsDataURL(file);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold cursor-pointer"
                >
                  Upload Logo
                </button>
                {companyForm.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setCompanyForm((prev) => ({ ...prev, logoDataUrl: '' }))}
                    className="px-3 py-2 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Company Name</label>
              <input
                type="text"
                disabled={!isEditingCompany}
                value={safeText(isEditingCompany ? companyForm.name : company?.name)}
                onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs ${
                  !isEditingCompany ? 'bg-slate-50 text-slate-700 cursor-not-allowed' : ''
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Tagline</label>
              <input
                type="text"
                disabled={!isEditingCompany}
                value={safeText(isEditingCompany ? companyForm.tagline : company?.tagline)}
                onChange={(e) => setCompanyForm({ ...companyForm, tagline: e.target.value })}
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs ${
                  !isEditingCompany ? 'bg-slate-50 text-slate-700 cursor-not-allowed' : ''
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">GSTIN</label>
              <input
                type="text"
                disabled={!isEditingCompany}
                value={safeText(isEditingCompany ? companyForm.gstin : company?.gstin)}
                onChange={(e) => setCompanyForm({ ...companyForm, gstin: e.target.value })}
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono ${
                  !isEditingCompany ? 'bg-slate-50 text-slate-700 cursor-not-allowed' : ''
                }`}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Official Email</label>
              <input
                type="email"
                disabled={!isEditingCompany}
                value={safeText(isEditingCompany ? companyForm.email : company?.email)}
                onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })}
                className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs ${
                  !isEditingCompany ? 'bg-slate-50 text-slate-700 cursor-not-allowed' : ''
                }`}
              />
              <p className="mt-1 text-[10.5px] text-slate-500">
                Used dynamically as the sender address for Forgot Password OTP emails.
              </p>
            </div>
          </div>

          {isEditingCompany && (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCompanyForm(company);
                  setIsEditingCompany(false);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl tf-brand-btn text-white text-xs font-bold cursor-pointer"
              >
                Save Company Details
              </button>
            </div>
          )}
        </form>
      )}

      {subTab === 'domains' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Domain ID</th>
                  <th className="px-4 py-3">Domain Name</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {safeDomains.map((dom) => (
                  <tr key={dom.id} className="hover:bg-slate-50/70">
                    <td style={{ color: 'var(--tf-primary)' }} className="px-4 py-3 font-mono font-bold">
                      {safeText(dom.id)}
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900">{safeText(dom.name)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={dom.status || 'Active'} />
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEditDomain(dom)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 cursor-pointer"
                      >
                        <Icon name="edit" className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDomain?.(dom.id)}
                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                      >
                        <Icon name="trash" className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {domainModalOpen && (
            <div
              onClick={() => setDomainModalOpen(false)}
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-5"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h3 className="text-base font-extrabold text-slate-900">
                    {editingDomain ? `Edit Domain (${safeText(editingDomain.id)})` : 'Add Domain'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setDomainModalOpen(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                  >
                    <Icon name="x" className="w-5 h-5" />
                  </button>
                </div>

                <form onSubmit={handleSaveDomain} className="space-y-5">
                  <div className="flex flex-wrap items-center gap-3.5">
                    <div className="relative w-36">
                      <span className="absolute -top-2 left-3 px-1 bg-white text-[10px] font-bold text-slate-500">
                        Domain ID
                      </span>
                      <input
                        type="text"
                        readOnly
                        value={editingDomain ? safeText(editingDomain.id) : nextDomainId}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-800"
                      />
                    </div>

                    <div className="flex-1 min-w-[200px]">
                      <input
                        type="text"
                        required
                        value={domainName}
                        onChange={(e) => setDomainName(e.target.value)}
                        placeholder="Domain Name *"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-bold text-slate-700">Status</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={domainActive}
                        onClick={() => setDomainActive((prev) => !prev)}
                        className={`relative w-11 h-6 rounded-full transition cursor-pointer ${
                          domainActive ? 'bg-orange-500' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white shadow-xs transform transition-transform ${
                            domainActive ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                      <span className={`text-xs font-extrabold ${domainActive ? 'text-orange-600' : 'text-slate-500'}`}>
                        {domainActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setDomainModalOpen(false)}
                      className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Save Domain
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'departments' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setEditingDept(null);
                setDeptName('');
                setDeptHead('');
                setDeptStatus('Active');
                setDeptModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold cursor-pointer"
            >
              <Icon name="plus" className="w-4 h-4" />
              Department
            </button>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Department Name</th>
                  <th className="px-4 py-3">Department Head</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {safeDepartments.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-3 font-mono font-bold text-indigo-600">{safeText(d.id)}</td>
                    <td className="px-4 py-3 font-bold text-slate-900">{safeText(d.name)}</td>
                    <td className="px-4 py-3 text-slate-600">{safeText(d.head, '—')}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDept(d);
                          setDeptName(safeText(d.name));
                          setDeptHead(safeText(d.head));
                          setDeptStatus(safeText(d.status, 'Active'));
                          setDeptModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 cursor-pointer"
                      >
                        <Icon name="edit" className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDepartment?.(d.id)}
                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                      >
                        <Icon name="trash" className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {deptModalOpen && (
            <div
              onClick={() => setDeptModalOpen(false)}
              className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
              >
                <h3 className="text-base font-extrabold text-slate-900">
                  {editingDept ? 'Edit Department' : 'New Department'}
                </h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!deptName.trim()) return;
                    const payload = { name: deptName.trim(), head: deptHead.trim(), status: deptStatus };
                    if (editingDept) onUpdateDepartment?.(editingDept.id, payload);
                    else onCreateDepartment?.(payload);
                    setDeptModalOpen(false);
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Department Name *</label>
                    <input
                      type="text"
                      required
                      value={deptName}
                      onChange={(e) => setDeptName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Department Head</label>
                    <input
                      type="text"
                      value={deptHead}
                      onChange={(e) => setDeptHead(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                    <select
                      value={deptStatus}
                      onChange={(e) => setDeptStatus(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                    >
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setDeptModalOpen(false)}
                      className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                    >
                      Cancel
                    </button>
                    <button type="submit" className="px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold">
                      Save
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'employees' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setEditingEmp(null);
                setEmpName('');
                setEmpDesignation('Software Engineer');
                setEmpDept(safeDepartments[0]?.name || '');
                setEmpEmail('');
                setEmpPhone('');
                setEmpStatus('Active');
                setEmpModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold cursor-pointer"
            >
              <Icon name="plus" className="w-4 h-4" />
              Employee
            </button>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Emp Code</th>
                  <th className="px-4 py-3">Employee Name</th>
                  <th className="px-4 py-3">Designation</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {safeEmployees.map((emp) => (
                  <tr key={emp.id}>
                    <td className="px-4 py-3 font-mono font-bold text-indigo-600">{safeText(emp.code || emp.id)}</td>
                    <td className="px-4 py-3 font-bold text-slate-900">{safeText(emp.name)}</td>
                    <td className="px-4 py-3 text-slate-600">{safeText(emp.designation)}</td>
                    <td className="px-4 py-3 text-slate-600">{safeText(emp.department)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={emp.status} />
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEmp(emp);
                          setEmpName(safeText(emp.name));
                          setEmpDesignation(safeText(emp.designation));
                          setEmpDept(safeText(emp.department));
                          setEmpEmail(safeText(emp.email));
                          setEmpPhone(safeText(emp.phone));
                          setEmpStatus(safeText(emp.status, 'Active'));
                          setEmpModalOpen(true);
                        }}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 cursor-pointer"
                      >
                        <Icon name="edit" className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteEmployee?.(emp.id)}
                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                      >
                        <Icon name="trash" className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {empModalOpen && (
            <div
              onClick={() => setEmpModalOpen(false)}
              className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
              >
                <h3 className="text-base font-extrabold text-slate-900">
                  {editingEmp
                    ? `Edit Employee (${safeText(editingEmp.code || editingEmp.id)})`
                    : `New Employee (${safeText(nextEmployeeCode)})`}
                </h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!empName.trim()) return;
                    const payload = {
                      name: empName.trim(),
                      designation: empDesignation.trim() || 'Software Engineer',
                      department: empDept,
                      email: empEmail.trim(),
                      phone: empPhone.trim(),
                      status: empStatus
                    };
                    if (editingEmp) onUpdateEmployee?.(editingEmp.id, payload);
                    else onCreateEmployee?.(payload);
                    setEmpModalOpen(false);
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={empName}
                      onChange={(e) => setEmpName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Designation</label>
                      <select
                        value={empDesignation}
                        onChange={(e) => setEmpDesignation(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                      >
                        <option value="Team Leader">Team Leader</option>
                        <option value="Senior Full-Stack Engineer">Senior Full-Stack Engineer</option>
                        <option value="Backend & ERP Engineer">Backend &amp; ERP Engineer</option>
                        <option value="Frontend & UI Engineer">Frontend &amp; UI Engineer</option>
                        <option value="QA & Automation Lead">QA &amp; Automation Lead</option>
                        <option value="Software Engineer">Software Engineer</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Department</label>
                      <select
                        value={empDept}
                        onChange={(e) => setEmpDept(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                      >
                        {safeDepartments.map((d) => (
                          <option key={d.id} value={d.name}>
                            {safeText(d.name)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEmpModalOpen(false)}
                      className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                    >
                      Cancel
                    </button>
                    <button type="submit" className="px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold">
                      Save Employee
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'serials' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveSerials?.(serialForm);
            flashSaved('Document numbering updated!');
          }}
          className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { label: 'Client Prefix / Next', pKey: 'clientPrefix', nKey: 'clientNext' },
              { label: 'Employee Prefix / Next', pKey: 'employeePrefix', nKey: 'employeeNext' },
              { label: 'Project Prefix / Next', pKey: 'projectPrefix', nKey: 'projectNext' },
              { label: 'Task Prefix / Next', pKey: 'taskPrefix', nKey: 'taskNext' },
              { label: 'Emergency Prefix / Next', pKey: 'emergencyPrefix', nKey: 'emergencyNext' }
            ].map((item) => (
              <div key={item.pKey} className="p-4 rounded-xl bg-slate-50 border border-slate-200/70 space-y-2">
                <div className="text-xs font-bold text-slate-700">{item.label}</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={safeText(serialForm[item.pKey])}
                    onChange={(e) => setSerialForm({ ...serialForm, [item.pKey]: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono"
                  />
                  <input
                    type="number"
                    value={Number(serialForm[item.nKey]) || 101}
                    onChange={(e) =>
                      setSerialForm({ ...serialForm, [item.nKey]: parseInt(e.target.value, 10) || 101 })
                    }
                    className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-5 py-2.5 rounded-xl tf-brand-btn text-white text-xs font-bold cursor-pointer">
              Save Numbering Rules
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// ============================================================================
// 8. CLIENT MASTER VIEW
// ============================================================================
function ClientsMasterView({
  clients = [],
  projects = [],
  canManage,
  nextClientCode,
  onCreateClient,
  onUpdateClient,
  onDeleteClient
}) {
  const safeClients = Array.isArray(clients) ? clients : [];
  const safeProjects = Array.isArray(projects) ? projects : [];

  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [linkedProjectsPopupClient, setLinkedProjectsPopupClient] = useState(null);

  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('');
  const [status, setStatus] = useState('Active');

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeClients.filter(
      (c) =>
        !q ||
        safeText(c.id).toLowerCase().includes(q) ||
        safeText(c.name).toLowerCase().includes(q) ||
        safeText(c.contactPerson).toLowerCase().includes(q) ||
        safeText(c.city).toLowerCase().includes(q)
    );
  }, [safeClients, search]);

  const openAdd = () => {
    setEditingClient(null);
    setName('');
    setContactPerson('');
    setPhone('');
    setEmail('');
    setGstin('');
    setCity('');
    setStatus('Active');
    setIsModalOpen(true);
  };

  const openEdit = (c) => {
    setEditingClient(c);
    setName(safeText(c.name));
    setContactPerson(safeText(c.contactPerson));
    setPhone(safeText(c.phone));
    setEmail(safeText(c.email));
    setGstin(safeText(c.gstin));
    setCity(safeText(c.city));
    setStatus(safeText(c.status, 'Active'));
    setIsModalOpen(true);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const payload = {
      name: name.trim(),
      contactPerson: contactPerson.trim(),
      phone: phone.trim(),
      email: email.trim(),
      gstin: gstin.trim(),
      city: city.trim(),
      status
    };
    if (editingClient) onUpdateClient?.(editingClient.id, payload);
    else onCreateClient?.(payload);
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div style={{ backgroundColor: 'var(--tf-primary-soft)', color: 'var(--tf-primary)' }} className="p-2 rounded-xl">
            <Icon name="client" className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">Client Master</h2>
            <p className="text-[11.5px] text-slate-500">
              Manage client organizations, SPOC contacts, GSTIN details, and linked project counts.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:flex-initial">
            <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client ID, name, SPOC..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs w-full sm:w-56"
            />
          </div>
          {canManage && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Icon name="plus" className="w-3.5 h-3.5" />
              New Client ({safeText(nextClientCode)})
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-[11.5px]">
          <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
            <tr>
              <th className="px-4 py-3">Client ID</th>
              <th className="px-4 py-3">Client Organization</th>
              <th className="px-4 py-3">Contact Person</th>
              <th className="px-4 py-3">GSTIN &amp; City</th>
              <th className="px-4 py-3 text-center">Linked Projects</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredClients.map((c) => {
              const linkedCount = safeProjects.filter(
                (p) =>
                  p.clientId === c.id ||
                  safeText(p.clientName).toLowerCase() === safeText(c.name).toLowerCase()
              ).length;

              return (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td style={{ color: 'var(--tf-primary)' }} className="px-4 py-3 font-mono font-bold whitespace-nowrap">
                    {safeText(c.id)}
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-900">{safeText(c.name)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    <div className="font-semibold text-slate-800">{safeText(c.contactPerson, '—')}</div>
                    <div className="text-[10.5px] text-slate-400">
                      {safeText(c.phone, '—')} • {safeText(c.email, '—')}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <div className="font-mono text-[10.5px]">{safeText(c.gstin, '—')}</div>
                    <div className="text-[10.5px] text-slate-400">{safeText(c.city, '—')}</div>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => setLinkedProjectsPopupClient(c)}
                      className="inline-flex items-center justify-center min-w-[32px] px-2.5 py-0.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white font-extrabold border border-indigo-200 transition cursor-pointer"
                    >
                      {linkedCount}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={c.status || 'Active'} />
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 cursor-pointer"
                        >
                          <Icon name="edit" className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteClient?.(c.id)}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                        >
                          <Icon name="trash" className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingClient ? `Edit Client (${safeText(editingClient.id)})` : `New Client (${safeText(nextClientCode)})`}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1.5 text-slate-400">
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Client Organization Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Contact Person (SPOC)</label>
                  <input
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">GSTIN</label>
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">City / Location</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold">
                  Save Client
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {linkedProjectsPopupClient && (
        <div
          onClick={() => setLinkedProjectsPopupClient(null)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {safeText(linkedProjectsPopupClient.name)} — Linked Projects
                </h3>
                <p className="text-xs text-slate-500">Client ID: {safeText(linkedProjectsPopupClient.id)}</p>
              </div>
              <button
                type="button"
                onClick={() => setLinkedProjectsPopupClient(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200/80">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-3">Project Code</th>
                    <th className="px-4 py-3">Project Name</th>
                    <th className="px-4 py-3">Domain</th>
                    <th className="px-4 py-3">Country</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {safeProjects
                    .filter(
                      (p) =>
                        p.clientId === linkedProjectsPopupClient.id ||
                        safeText(p.clientName).toLowerCase() ===
                          safeText(linkedProjectsPopupClient.name).toLowerCase()
                    )
                    .map((cp) => (
                      <tr key={cp.id}>
                        <td className="px-4 py-3 font-mono font-bold text-indigo-600">{safeText(cp.code)}</td>
                        <td className="px-4 py-3 font-bold text-slate-900">{safeText(cp.name)}</td>
                        <td className="px-4 py-3 text-slate-600">{safeText(cp.domain, '—')}</td>
                        <td className="px-4 py-3 text-slate-600">{safeText(cp.country, '—')}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={cp.status} />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 9. PROJECTS MASTER VIEW & FORM MODAL
// ============================================================================
function ProjectsMasterView({
  projects = [],
  tasks = [],
  clients = [],
  domains = DEFAULT_DOMAINS,
  departments = [],
  employees = [],
  canManage,
  nextProjectCode,
  onCreateProject,
  onUpdateProject,
  onDeleteProject
}) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [tasksPopupProject, setTasksPopupProject] = useState(null);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeProjects.filter(
      (p) =>
        !q ||
        safeText(p.code).toLowerCase().includes(q) ||
        safeText(p.name).toLowerCase().includes(q) ||
        safeText(p.clientName).toLowerCase().includes(q) ||
        safeText(p.domain).toLowerCase().includes(q) ||
        safeText(p.country).toLowerCase().includes(q)
    );
  }, [safeProjects, search]);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">Projects Master</h2>
          <p className="text-[11.5px] text-slate-500">
            Track client projects, domains, countries, assigned Managers &amp; Team Leaders, and deliverables.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:flex-initial">
            <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search project, domain, country..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs w-full sm:w-56"
            />
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setEditingProject(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-bold cursor-pointer"
            >
              <Icon name="plus" className="w-3.5 h-3.5" />
              New Project ({safeText(nextProjectCode)})
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-[11.5px]">
          <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
            <tr>
              <th className="px-4 py-3">Project Code</th>
              <th className="px-4 py-3">Project Name</th>
              <th className="px-4 py-3">Domain &amp; Country</th>
              <th className="px-4 py-3">Client &amp; Dept</th>
              <th className="px-4 py-3">Manager</th>
              <th className="px-4 py-3">Team Leader</th>
              <th className="px-3 py-3 text-center">Tasks</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredProjects.map((p) => {
              const pTasks = safeTasks.filter((t) => t.projectId === p.id);
              const tlEmp = safeEmployees.find(
                (emp) =>
                  emp.id === p.projectManagerId ||
                  safeText(emp.name).toLowerCase() === safeText(p.projectManagerName).toLowerCase()
              );
              const resolvedManagerName =
                safeText(p.managerName) ||
                safeText(tlEmp?.managerName) ||
                'Unassigned';
              return (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td style={{ color: 'var(--tf-primary)' }} className="px-4 py-3 font-mono font-bold whitespace-nowrap">
                    {safeText(p.code)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{safeText(p.name)}</div>
                    <div className="text-[10.5px] text-slate-400">{safeText(p.description)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-800">{safeText(p.domain, '—')}</div>
                    <div className="text-[10.5px] text-slate-500">{safeText(p.country, '—')}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800">{safeText(p.clientName, '—')}</div>
                    <div className="text-[10.5px] text-slate-400">{safeText(p.department)}</div>
                  </td>
                  <td className="px-4 py-3 font-bold text-amber-800 whitespace-nowrap">
                    {resolvedManagerName}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap">
                    {safeText(p.projectManagerName, 'Unassigned')}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <button
                      type="button"
                      onClick={() => setTasksPopupProject(p)}
                      className="inline-flex items-center justify-center min-w-[32px] px-2.5 py-0.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white font-extrabold border border-indigo-200 transition cursor-pointer"
                    >
                      {pTasks.length}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={p.status} />
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProject(p);
                            setModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 cursor-pointer"
                        >
                          <Icon name="edit" className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProject?.(p.id)}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                        >
                          <Icon name="trash" className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {tasksPopupProject && (
        <div
          onClick={() => setTasksPopupProject(null)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {safeText(tasksPopupProject.code)} • {safeText(tasksPopupProject.name)} — All Tasks
                </h3>
                <p className="text-xs text-slate-500">
                  Client: {safeText(tasksPopupProject.clientName, '—')} • TL: {safeText(tasksPopupProject.projectManagerName, '—')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTasksPopupProject(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const projTasks = safeTasks.filter((t) => t.projectId === tasksPopupProject.id);
              if (projTasks.length === 0) {
                return (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No tasks found under this project.
                  </div>
                );
              }
              return (
                <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                      <tr>
                        <th className="px-4 py-3">Task ID</th>
                        <th className="px-4 py-3">Deliverable</th>
                        <th className="px-4 py-3">Assignee</th>
                        <th className="px-4 py-3">Expected</th>
                        <th className="px-4 py-3">Work Done</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {projTasks.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono font-bold text-indigo-600">{safeText(t.code)}</td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{safeText(t.title)}</div>
                            <div className="text-[11px] text-slate-400">{safeText(t.description)}</div>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-800">{safeText(t.assigneeName, '—')}</td>
                          <td className="px-4 py-3 font-semibold text-slate-700">{formatDurationLabel(t.expectedTime)}</td>
                          <td className="px-4 py-3 font-semibold text-slate-700">
                            {t.workDoneTime ? formatDurationLabel(t.workDoneTime) : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={t.status} />
                        {t.approvalStatus && (
                          <StatusBadge status={t.approvalStatus} />
                        )}
                      </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {modalOpen && (
        <ProjectFormModal
          project={editingProject}
          nextCode={nextProjectCode}
          clients={clients}
          domains={domains}
          departments={departments}
          employees={safeEmployees}
          onClose={() => setModalOpen(false)}
          onSave={(data) => {
            if (editingProject) onUpdateProject?.(editingProject.id, data);
            else onCreateProject?.(data);
            setModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

function ProjectFormModal({ project, nextCode, clients = [], domains = DEFAULT_DOMAINS, departments = [], employees = [], onClose, onSave }) {
  const safeClients = Array.isArray(clients) ? clients : [];
  const safeDepartments = Array.isArray(departments) ? departments : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const activeDomains = (Array.isArray(domains) ? domains : []).filter((d) => (d.status || 'Active') === 'Active');

  const managerOptions = useMemo(() => {
    const mgrs = safeEmployees.filter((emp) =>
      safeText(emp.designation).toLowerCase().includes('manager')
    );
    return mgrs.length > 0 ? mgrs : safeEmployees;
  }, [safeEmployees]);

  const [name, setName] = useState(safeText(project?.name));
  const [clientId, setClientId] = useState(safeText(project?.clientId || safeClients[0]?.id));
  const [domain, setDomain] = useState(safeText(project?.domain || activeDomains[0]?.name));
  const [country, setCountry] = useState(safeText(project?.country, 'India'));
  const [department, setDepartment] = useState(safeText(project?.department || safeDepartments[0]?.name));
  const [managerId, setManagerId] = useState(safeText(project?.managerId || managerOptions[0]?.id));
  const [projectManagerId, setProjectManagerId] = useState(safeText(project?.projectManagerId || safeEmployees[0]?.id));
  const [startDate, setStartDate] = useState(safeText(project?.startDate, '2026-12-12'));
  const [endDate, setEndDate] = useState(safeText(project?.endDate, '2027-01-30'));
  const [description, setDescription] = useState(safeText(project?.description));
  const [status, setStatus] = useState(safeText(project?.status, 'Active'));

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const selectedClient = safeClients.find((c) => c.id === clientId);
    const selectedMgr = managerOptions.find((emp) => emp.id === managerId) || safeEmployees.find((emp) => emp.id === managerId);
    const selectedTl = safeEmployees.find((emp) => emp.id === projectManagerId);
    onSave?.({
      name: name.trim(),
      clientId: selectedClient?.id || '',
      clientName: safeText(selectedClient?.name),
      domain,
      country,
      department,
      managerId: selectedMgr?.id || '',
      managerName: safeText(selectedMgr?.name, 'Unassigned'),
      projectManagerId: selectedTl?.id || '',
      projectManagerName: safeText(selectedTl?.name, 'Unassigned'),
      startDate,
      endDate,
      description: description.trim(),
      status
    });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl border border-slate-200 space-y-3.5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 className="text-base font-extrabold text-slate-900">
            {project ? `Edit Project (${safeText(project.code)})` : `New Project (${safeText(nextCode)})`}
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg">
            <Icon name="x" className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Project Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Client Organization</label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="">-- Select Client --</option>
                {safeClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {safeText(c.id)} • {safeText(c.name)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Domain</label>
              <select
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="">-- Select Domain --</option>
                {activeDomains.map((d) => (
                  <option key={d.id} value={d.name}>
                    {safeText(d.name)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Country</label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                {COUNTRIES_LIST.map((cty) => (
                  <option key={cty} value={cty}>
                    {cty}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Department</label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                {safeDepartments.map((d) => (
                  <option key={d.id} value={d.name}>
                    {safeText(d.name)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Manager</label>
              <select
                value={managerId}
                onChange={(e) => setManagerId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="">-- Select Manager --</option>
                {managerOptions.map((mgr) => (
                  <option key={mgr.id} value={mgr.id}>
                    {safeText(mgr.name)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Team Leader</label>
              <select
                value={projectManagerId}
                onChange={(e) => setProjectManagerId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                {safeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {safeText(emp.name)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="Active">Active</option>
                <option value="Completed">Completed</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Scope / Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
            >
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold">
              Save Project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 10. TASK MANAGEMENT VIEW, FORM MODAL & DETAILS DRAWER
// ============================================================================
function TaskManagementView({
  currentUser,
  projects = [],
  tasks = [],
  employees = [],
  users = [],
  nextTaskCode,
  onCreateTask,
  onBulkCreateTasks,
  onUpdateTask,
  onBatchAssignTasks,
  onDeleteTask,
  onTaskStatusChange,
  onApproveTask,
  onRescheduleTask,
  onOpenTaskDrawer
}) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const safeUsers = Array.isArray(users) ? users : [];

  const isAdminOrTL =
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'Manager' ||
    currentUser?.role === 'Team Leader';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [employeeFilter, setEmployeeFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [unassignedModalOpen, setUnassignedModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [reschedulingTask, setReschedulingTask] = useState(null);

  const unassignedTasksCount = useMemo(
    () =>
      safeTasks.filter(
        (t) => !t.assigneeId || safeText(t.assigneeName) === 'Unassigned' || t.status === 'Unassigned'
      ).length,
    [safeTasks]
  );

  const isTaskOpened = (task) =>
    Boolean(safeText(task?.openedAt).trim()) ||
    Boolean(task?.openedTimestamp) ||
    ['Open', 'Processing', 'Solution Provided', 'Close'].includes(safeText(task?.status));

  const canEditTask = (task) => {
    const allowedRole = ['Admin', 'Manager', 'Team Leader'].includes(safeText(currentUser?.role));
    return allowedRole && !isTaskOpened(task);
  };

  const visibleTasks = useMemo(() => {
    return safeTasks.filter((t) => {
      if (!isAdminOrTL) {
        const isMine =
          t.assigneeId === currentUser?.employeeId ||
          safeText(t.assigneeName).toLowerCase() === safeText(currentUser?.fullName).toLowerCase();
        if (!isMine) return false;
      }
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (projectFilter !== 'ALL' && t.projectId !== projectFilter) return false;
      if (employeeFilter === 'UNASSIGNED') {
        if (t.assigneeId) return false;
      } else if (employeeFilter !== 'ALL') {
        if (t.assigneeId !== employeeFilter && safeText(t.assigneeName) !== employeeFilter) return false;
      }
      const q = search.trim().toLowerCase();
      if (
        q &&
        !safeText(t.code).toLowerCase().includes(q) &&
        !safeText(t.title).toLowerCase().includes(q) &&
        !safeText(t.createdBy).toLowerCase().includes(q) &&
        !safeText(t.createdByName).toLowerCase().includes(q) &&
        !safeText(t.assigneeName).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeTasks, isAdminOrTL, currentUser, statusFilter, projectFilter, employeeFilter, search]);

  const totalPages = Math.max(1, Math.ceil(visibleTasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedTasks = useMemo(
    () => visibleTasks.slice((safePage - 1) * pageSize, safePage * pageSize),
    [visibleTasks, safePage, pageSize]
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
        <div>
          <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">Task Management</h2>
          <p className="text-[11.5px] text-slate-500">
            Workflow: Team Leader assigns → Employee sets Open → Processing → Solution Provided → Team Leader verifies &amp; Closes.
          </p>
        </div>
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 w-full">
          <div className="relative flex-1 min-w-[130px]">
            <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search task ID, title, employee..."
              className="pl-7 pr-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] w-full"
            />
          </div>
          <select
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setPage(1);
            }}
            className="px-2 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold bg-white max-w-[115px] shrink-0"
          >
            <option value="ALL">All Projects</option>
            {safeProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {safeText(p.code)} • {safeText(p.name)}
              </option>
            ))}
          </select>
          {isAdminOrTL && (
            <select
              aria-label="Filter by employee"
              value={employeeFilter}
              onChange={(e) => {
                setEmployeeFilter(e.target.value);
                setPage(1);
              }}
              className="px-2 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold bg-white max-w-[120px] shrink-0"
            >
              <option value="ALL">All Employees</option>
              <option value="UNASSIGNED">Unassigned Only</option>
              {safeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {safeText(emp.name)}
                </option>
              ))}
            </select>
          )}
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-2 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold bg-white max-w-[105px] shrink-0"
          >
            <option value="ALL">All Statuses</option>
            <option value="Unassigned">Unassigned</option>
            <option value="Assigned">Assigned</option>
            <option value="Open">Open</option>
            <option value="Processing">Processing</option>
            <option value="Solution Provided">Solution Provided</option>
            <option value="Close">Close</option>
          </select>
          {isAdminOrTL && (
            <>
              <button
                type="button"
                onClick={() => setUnassignedModalOpen(true)}
                title="View all tasks without Employee Names and assign employees manually"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Upload Tasks Assign</span>
                {unassignedTasksCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-600 text-white text-[10px] leading-none font-extrabold">
                    {unassignedTasksCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setBulkModalOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Icon name="upload" className="w-3.5 h-3.5" />
                Bulk Upload
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingTask(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl tf-brand-btn text-white text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Icon name="plus" className="w-3.5 h-3.5" />
                Assign Task ({safeText(nextTaskCode)})
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-[11px]">
          <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100 text-[10px]">
            <tr>
              <th className="px-2.5 py-2.5 whitespace-nowrap">Task ID</th>
              <th className="px-2.5 py-2.5">Deliverable</th>
              <th className="px-2.5 py-2.5">Project</th>
              <th className="px-2.5 py-2.5">Created By</th>
              <th className="px-2.5 py-2.5">Assignee</th>
              <th className="px-2.5 py-2.5 whitespace-nowrap">Expected</th>
              <th className="px-2.5 py-2.5 whitespace-nowrap">Work Done</th>
              <th className="px-2.5 py-2.5">Status</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedTasks.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-400 text-xs">
                  No tasks match the selected filters.
                </td>
              </tr>
            ) : (
              paginatedTasks.map((t) => {
              const proj = safeProjects.find((p) => p.id === t.projectId);
              const isAssignee =
                t.assigneeId === currentUser?.employeeId ||
                safeText(t.assigneeName).toLowerCase() ===
                  safeText(currentUser?.fullName).toLowerCase();
              const allowEdit = canEditTask(t);
              const creatorLabel =
                safeText(t.createdByName) ||
                safeText(
                  safeUsers.find(
                    (u) =>
                      safeText(u.username).toLowerCase() === safeText(t.createdBy).toLowerCase() ||
                      safeText(u.fullName).toLowerCase() === safeText(t.createdBy).toLowerCase() ||
                      safeText(u.employeeId).toLowerCase() === safeText(t.createdBy).toLowerCase()
                  )?.fullName
                ) ||
                safeText(t.createdBy, '—');

              return (
                <tr key={t.id} className="hover:bg-slate-50/70">
                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onOpenTaskDrawer?.(t.id)}
                      style={{ color: 'var(--tf-primary)' }}
                      className="font-mono font-bold whitespace-nowrap hover:underline cursor-pointer"
                    >
                      {safeText(t.code)}
                    </button>
                  </td>
                  <td className="px-2.5 py-2.5 min-w-[135px] max-w-[190px]">
                    <button
                      type="button"
                      onClick={() => onOpenTaskDrawer?.(t.id)}
                      className="font-bold text-slate-900 hover:text-indigo-600 text-left cursor-pointer leading-snug"
                    >
                      {safeText(t.title)}
                    </button>
                    <div className="flex flex-wrap items-center gap-1 mt-1">
                      <span className="shrink-0">
                        <PriorityBadge priority={t.priority} />
                      </span>
                      {t.openedAt && (
                        <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9.5px] text-slate-500 font-medium">
                          <span>Opened: {safeText(t.openedAt)}</span>
                          {t.solutionProvidedAt && (
                            <span>Solution: {safeText(t.solutionProvidedAt)}</span>
                          )}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-slate-600 max-w-[130px] leading-snug">
                    {proj ? `${safeText(proj.code)} • ${safeText(proj.name)}` : safeText(t.projectId, '—')}
                  </td>
                  <td className="px-2.5 py-2.5 font-semibold text-slate-700 leading-snug">{creatorLabel}</td>
                  <td className="px-2.5 py-2.5 font-semibold text-slate-800 leading-snug">
                    {!t.assigneeId || safeText(t.assigneeName) === 'Unassigned' ? (
                      isAdminOrTL && !isTaskOpened(t) ? (
                        <select
                          aria-label={`Assign employee for ${safeText(t.code)}`}
                          value=""
                          onChange={(e) => {
                            const emp = safeEmployees.find((item) => item.id === e.target.value);
                            if (!emp) return;
                            onUpdateTask?.(t.id, {
                              assigneeId: emp.id,
                              assigneeName: safeText(emp.name),
                              status: t.status === 'Unassigned' ? 'Assigned' : t.status
                            });
                          }}
                          className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-[10.5px] font-bold cursor-pointer max-w-[140px]"
                        >
                          <option value="">Unassigned (Select...)</option>
                          {safeEmployees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {safeText(emp.name)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10.5px] font-bold">
                          Unassigned
                        </span>
                      )
                    ) : (
                      safeText(t.assigneeName)
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 font-semibold text-slate-700 whitespace-nowrap">
                    {formatDurationLabel(t.expectedTime)}
                  </td>
                  <td className="px-2.5 py-2.5 font-extrabold whitespace-nowrap">
                    {t.workDoneTime ? (() => {
                      const expMins = durationToMinutes(t.expectedTime);
                      const doneMins = durationToMinutes(t.workDoneTime);
                      const isOvertime = expMins > 0 && doneMins > expMins;
                      return (
                        <span className={isOvertime ? 'text-rose-600' : 'text-emerald-600'}>
                          {formatDurationLabel(t.workDoneTime)}
                        </span>
                      );
                    })() : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <StatusBadge status={t.status} />
                      {t.approvalStatus && <StatusBadge status={t.approvalStatus} />}
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1">
                      {isAssignee && t.status === 'Assigned' && (
                        <button
                          type="button"
                          onClick={() => onTaskStatusChange?.(t.id, 'Open')}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10.5px] font-bold cursor-pointer"
                        >
                          Mark Open
                        </button>
                      )}
                      {isAssignee && t.status === 'Open' && (
                        <button
                          type="button"
                          onClick={() => onTaskStatusChange?.(t.id, 'Processing')}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold cursor-pointer"
                        >
                          Start Processing
                        </button>
                      )}
                      {isAssignee && t.status === 'Processing' && (
                        <button
                          type="button"
                          onClick={() => onTaskStatusChange?.(t.id, 'Solution Provided')}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-bold cursor-pointer"
                        >
                          Solution Provided
                        </button>
                      )}
                      {isAdminOrTL && t.status === 'Solution Provided' && (
                        <>
                          <button
                            type="button"
                            onClick={() => onTaskStatusChange?.(t.id, 'Close')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold cursor-pointer"
                          >
                            Close Task
                          </button>
                          <button
                            type="button"
                            onClick={() => setReschedulingTask(t)}
                            className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-bold cursor-pointer"
                          >
                            Reschedule
                          </button>
                        </>
                      )}
                      {allowEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTask(t);
                            setModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 cursor-pointer"
                        >
                          <Icon name="edit" className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isAdminOrTL && (
                        <button
                          type="button"
                          onClick={() => onDeleteTask?.(t.id)}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                        >
                          <Icon name="trash" className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })
            )}
          </tbody>
        </table>
        {visibleTasks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-t border-slate-100 bg-slate-50/70 text-[11px] text-slate-600">
            <div className="font-semibold">
              Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, visibleTasks.length)} of{' '}
              {visibleTasks.length.toLocaleString()} tasks
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <span className="font-bold text-slate-800">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {modalOpen && (
        <TaskFormModal
          task={editingTask}
          nextCode={nextTaskCode}
          projects={safeProjects}
          employees={safeEmployees}
          onClose={() => setModalOpen(false)}
          onSave={(data) => {
            if (editingTask) onUpdateTask?.(editingTask.id, data);
            else onCreateTask?.(data);
            setModalOpen(false);
          }}
        />
      )}

      {bulkModalOpen && (
        <BulkTaskUploadModal
          projects={safeProjects}
          employees={safeEmployees}
          onClose={() => setBulkModalOpen(false)}
          onImport={(rows) => {
            onBulkCreateTasks?.(rows);
            setBulkModalOpen(false);
          }}
        />
      )}

      {unassignedModalOpen && (
        <UnassignedTasksAssignModal
          tasks={safeTasks}
          projects={safeProjects}
          employees={safeEmployees}
          users={safeUsers}
          onClose={() => setUnassignedModalOpen(false)}
          onAssignTask={(taskId, emp) =>
            onUpdateTask?.(taskId, {
              assigneeId: emp.id,
              assigneeName: safeText(emp.name),
              status: 'Assigned'
            })
          }
          onBatchAssignTasks={(assignments) => onBatchAssignTasks?.(assignments)}
          onUploadUnassignedTasks={(rows) => onBulkCreateTasks?.(rows)}
        />
      )}

      {reschedulingTask && (
        <div
          onClick={() => setReschedulingTask(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200"
          >
            <RescheduleTimeBox
              title={`Reschedule Task (${safeText(reschedulingTask.code)})`}
              currentDeadline={reschedulingTask.expectedTime}
              onConfirm={(hhmm) => {
                onRescheduleTask?.(reschedulingTask.id, hhmm);
                setReschedulingTask(null);
              }}
              onCancel={() => setReschedulingTask(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function TaskFormModal({ task, nextCode, projects = [], employees = [], onClose, onSave }) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const initialParts = safeText(task?.expectedTime, '1:00').split(':');
  const [title, setTitle] = useState(safeText(task?.title));
  const [projectId, setProjectId] = useState(safeText(task?.projectId || safeProjects[0]?.id));
  const [assigneeId, setAssigneeId] = useState(
    task ? safeText(task.assigneeId) : safeText(safeEmployees[1]?.id || safeEmployees[0]?.id)
  );
  const [priority, setPriority] = useState(safeText(task?.priority, 'Medium'));
  const [expHours, setExpHours] = useState(String(parseInt(initialParts[0], 10) || 0));
  const [expMinutes, setExpMinutes] = useState(
    String(parseInt(initialParts[1], 10) || 0).padStart(2, '0')
  );
  const [description, setDescription] = useState(safeText(task?.description));

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    const emp = safeEmployees.find((item) => item.id === assigneeId);
    const formattedExpected = `${parseInt(expHours, 10) || 0}:${String(
      parseInt(expMinutes, 10) || 0
    ).padStart(2, '0')}`;
    const nextStatus = emp?.id
      ? task?.status && task.status !== 'Unassigned'
        ? task.status
        : 'Assigned'
      : task?.status && !['Assigned', 'Unassigned'].includes(task.status)
      ? task.status
      : 'Unassigned';

    onSave?.({
      title: title.trim(),
      projectId,
      assigneeId: emp?.id || '',
      assigneeName: safeText(emp?.name, 'Unassigned'),
      status: nextStatus,
      priority,
      expectedTime: formattedExpected,
      description: description.trim()
    });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl border border-slate-200 space-y-3.5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 className="text-base font-extrabold text-slate-900">
            {task ? `Edit Task (${safeText(task.code)})` : `Assign New Task (${safeText(nextCode)})`}
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400">
            <Icon name="x" className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Task Deliverable Title *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Project</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                {safeProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {safeText(p.code)} • {safeText(p.name)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Assign to Employee</label>
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="">Unassigned (Assign later)</option>
                {safeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {safeText(emp.name)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Expected Time (Hrs : Mins)</label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={expHours}
                  onChange={(e) => setExpHours(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                >
                  {Array.from({ length: 25 }, (_, i) => (
                    <option key={i} value={String(i)}>
                      {i} hr
                    </option>
                  ))}
                </select>
                <select
                  value={expMinutes}
                  onChange={(e) => setExpMinutes(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                >
                  {Array.from({ length: 60 }, (_, i) => {
                    const mm = String(i).padStart(2, '0');
                    return (
                      <option key={mm} value={mm}>
                        {mm} min
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Task Instructions</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
            >
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold">
              {task ? 'Update Task' : assigneeId ? 'Assign Task' : 'Save Unassigned Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function BulkTaskUploadModal({ unassignedOnly = false, projects = [], employees = [], onClose, onImport }) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const fileInputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [rows, setRows] = useState([]);

  const handleFileSelected = async (file) => {
    if (!file) return;
    setErrorMsg('');
    setParsing(true);
    setFileName(file.name);
    try {
      const parsed = await parseTaskUploadFile(file, safeProjects, safeEmployees, { unassignedOnly });
      setRows(parsed);
    } catch (err) {
      setRows([]);
      setErrorMsg(err?.message || 'Unable to parse the selected Excel file.');
    } finally {
      setParsing(false);
    }
  };

  const updatePreviewRow = (idx, patch) => {
    setRows((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        const issues = [];
        if (!safeText(next.title).trim()) issues.push('Missing Task Title');
        if (!next.projectId) {
          issues.push(next.rawProject ? `Unknown Project ("${next.rawProject}")` : 'Missing Project');
        }
        return { ...next, issues };
      })
    );
  };

  const removePreviewRow = (idx) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const validRows = rows.filter((r) => r.issues.length === 0);
  const assignedCount = validRows.filter((r) => Boolean(r.assigneeId)).length;
  const unassignedCount = validRows.filter((r) => !r.assigneeId).length;
  const invalidCount = rows.length - validRows.length;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              {unassignedOnly ? 'Upload Tasks Assign' : 'Bulk Task Upload (Excel)'}
            </h3>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              {unassignedOnly
                ? 'Upload multiple tasks without Employee Names. All uploaded tasks remain Unassigned so you can manually assign employees whenever required.'
                : 'Upload multiple tasks at once. Rows with an Employee Name auto-assign; empty Employee Name uploads Unassigned for manual assignment later.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg cursor-pointer">
            <Icon name="x" className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between gap-3">
              <div>
                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-indigo-600">
                  Step 1 • Excel Template
                </div>
                <h4 className="text-xs font-extrabold text-slate-900 mt-1">
                  {unassignedOnly ? 'Download Upload Tasks Assign Template (.xlsx)' : 'Download Bulk Upload Template (.xlsx)'}
                </h4>
                <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                  {unassignedOnly ? (
                    <>
                      Includes <span className="font-semibold">Tasks Upload</span> (no Employee Name column) and a{' '}
                      <span className="font-semibold">Reference Data</span> sheet with active Projects. Assign employees manually after uploading.
                    </>
                  ) : (
                    <>
                      Includes <span className="font-semibold">Tasks Upload</span> and a{' '}
                      <span className="font-semibold">Reference Data</span> sheet with your active Projects and Employees. Leave{' '}
                      <span className="font-semibold">Employee Name</span> blank to upload unassigned.
                    </>
                  )}
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => downloadTaskBulkTemplate(safeProjects, safeEmployees, { unassignedOnly })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Icon name="download" className="w-3.5 h-3.5" />
                  Download Excel Template (.xlsx)
                </button>
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const droppedFile = e.dataTransfer?.files?.[0];
                if (droppedFile) handleFileSelected(droppedFile);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`p-4 rounded-2xl border-2 border-dashed cursor-pointer transition flex flex-col justify-center items-center text-center gap-1.5 ${
                dragOver
                  ? 'border-indigo-500 bg-indigo-50/80'
                  : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) handleFileSelected(picked);
                  e.target.value = '';
                }}
              />
              <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center">
                <Icon name="upload" className="w-4 h-4" />
              </div>
              <div className="text-xs font-extrabold text-slate-900">
                {parsing ? 'Reading workbook...' : fileName ? `Selected: ${fileName}` : 'Step 2 • Click or Drop Excel File Here'}
              </div>
              <div className="text-[11px] text-slate-500">Supports .xlsx, .xls (XML), and .csv files</div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          {rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
                    Total Rows: {rows.length}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Auto-Assigned: {assignedCount}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                    Unassigned: {unassignedCount}
                  </span>
                  {invalidCount > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                      Needs Fix: {invalidCount}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRows([]);
                    setFileName('');
                    setErrorMsg('');
                  }}
                  className="text-[11px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  Clear File
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200 text-[10px]">
                    <tr>
                      <th className="px-2.5 py-2">#</th>
                      <th className="px-2.5 py-2">Task Title *</th>
                      <th className="px-2.5 py-2">Project *</th>
                      <th className="px-2.5 py-2">Employee Assignment</th>
                      <th className="px-2.5 py-2">Priority</th>
                      <th className="px-2.5 py-2">Expected</th>
                      <th className="px-2.5 py-2">Status</th>
                      <th className="px-2.5 py-2 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row, idx) => {
                      const hasError = row.issues.length > 0;
                      return (
                        <tr key={`${row.rowNumber}-${idx}`} className={hasError ? 'bg-rose-50/40' : 'hover:bg-slate-50/70'}>
                          <td className="px-2.5 py-2 font-mono text-slate-500">{row.rowNumber}</td>
                          <td className="px-2.5 py-2 min-w-[180px]">
                            <input
                              type="text"
                              value={row.title}
                              onChange={(e) => updatePreviewRow(idx, { title: e.target.value })}
                              placeholder="Required title"
                              className="w-full px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold bg-white"
                            />
                            {row.description && (
                              <div className="text-[10px] text-slate-500 truncate max-w-[220px] mt-0.5" title={row.description}>
                                {row.description}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2 min-w-[165px]">
                            <select
                              value={row.projectId}
                              onChange={(e) => updatePreviewRow(idx, { projectId: e.target.value })}
                              className={`w-full px-2 py-1 rounded-lg border text-[11px] font-semibold bg-white ${
                                !row.projectId ? 'border-rose-300 text-rose-700' : 'border-slate-200 text-slate-800'
                              }`}
                            >
                              <option value="">
                                {row.rawProject ? `Select Project (Excel: ${row.rawProject})` : 'Select Project...'}
                              </option>
                              {safeProjects.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {safeText(p.code)} • {safeText(p.name)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2.5 py-2 min-w-[170px]">
                            <select
                              value={row.assigneeId}
                              onChange={(e) => {
                                const emp = safeEmployees.find((item) => item.id === e.target.value);
                                updatePreviewRow(idx, {
                                  assigneeId: emp?.id || '',
                                  assigneeName: emp?.name || 'Unassigned',
                                  employeeUnmatched: false
                                });
                              }}
                              className={`w-full px-2 py-1 rounded-lg border text-[11px] font-semibold bg-white ${
                                row.employeeUnmatched
                                  ? 'border-amber-300 text-amber-800'
                                  : row.assigneeId
                                  ? 'border-emerald-200 text-slate-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                              }`}
                            >
                              <option value="">
                                {row.employeeUnmatched
                                  ? `Unassigned (Excel "${row.rawEmployee}" not found)`
                                  : 'Unassigned (Assign later)'}
                              </option>
                              {safeEmployees.map((emp) => (
                                <option key={emp.id} value={emp.id}>
                                  {safeText(emp.name)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2.5 py-2">
                            <select
                              value={row.priority}
                              onChange={(e) => updatePreviewRow(idx, { priority: e.target.value })}
                              className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold bg-white"
                            >
                              <option value="High">High</option>
                              <option value="Medium">Medium</option>
                              <option value="Low">Low</option>
                            </select>
                          </td>
                          <td className="px-2.5 py-2 w-20">
                            <input
                              type="text"
                              value={row.expectedTime}
                              onChange={(e) => updatePreviewRow(idx, { expectedTime: e.target.value })}
                              className="w-16 px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-mono bg-white"
                            />
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap">
                            {hasError ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                                {row.issues[0]}
                              </span>
                            ) : row.assigneeId ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                Ready • Assigned
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                Ready • Unassigned
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => removePreviewRow(idx)}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Remove row"
                            >
                              <Icon name="trash" className="w-3.5 h-3.5" />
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

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 shrink-0">
          <div className="text-[11px] text-slate-500">
            {rows.length > 0
              ? `Ready to import ${validRows.length} valid task${validRows.length === 1 ? '' : 's'}${invalidCount > 0 ? ` (${invalidCount} row${invalidCount === 1 ? '' : 's'} with missing fields will be skipped)` : ''}.`
              : 'Download the Excel template or upload an existing .xlsx / .csv sheet to preview tasks.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={validRows.length === 0}
              onClick={() => onImport?.(validRows)}
              className="px-5 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              Upload {validRows.length > 0 ? `${validRows.length} ` : ''}Task{validRows.length === 1 ? '' : 's'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function UnassignedTasksAssignModal({
  tasks = [],
  projects = [],
  employees = [],
  users = [],
  onClose,
  onAssignTask,
  onBatchAssignTasks,
  onUploadUnassignedTasks
}) {
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const safeUsers = Array.isArray(users) ? users : [];

  const fileInputRef = useRef(null);
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedEmpByTask, setSelectedEmpByTask] = useState({});
  const [statusBanner, setStatusBanner] = useState('');
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);

  const unassignedTasks = useMemo(
    () =>
      safeTasks.filter(
        (t) => !t.assigneeId || safeText(t.assigneeName) === 'Unassigned' || t.status === 'Unassigned'
      ),
    [safeTasks]
  );

  const filteredUnassigned = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unassignedTasks.filter((t) => {
      if (projectFilter === 'NONE') {
        if (t.projectId) return false;
      } else if (projectFilter !== 'ALL') {
        if (t.projectId !== projectFilter) return false;
      }
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (q) {
        const proj = safeProjects.find((p) => p.id === t.projectId);
        const hay = [
          t.code,
          t.title,
          t.description,
          t.createdByName,
          t.createdBy,
          proj?.code,
          proj?.name
        ]
          .map((v) => safeText(v).toLowerCase())
          .join(' ');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unassignedTasks, search, projectFilter, priorityFilter, safeProjects]);

  const totalPages = Math.max(1, Math.ceil(filteredUnassigned.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => filteredUnassigned.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredUnassigned, safePage, pageSize]
  );

  const stagedAssignments = useMemo(() => {
    const list = [];
    unassignedTasks.forEach((t) => {
      const chosenId = selectedEmpByTask[t.id];
      if (!chosenId) return;
      const emp = safeEmployees.find((e) => e.id === chosenId);
      if (emp) list.push({ taskId: t.id, taskCode: t.code, employee: emp });
    });
    return list;
  }, [unassignedTasks, selectedEmpByTask, safeEmployees]);

  const handleSingleAssign = (task) => {
    const empId = selectedEmpByTask[task.id];
    const emp = safeEmployees.find((e) => e.id === empId);
    if (!emp) return;
    onAssignTask?.(task.id, emp);
    setSelectedEmpByTask((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
    setStatusBanner(`Assigned ${safeText(task.code)} to ${safeText(emp.name)}.`);
  };

  const handleAssignAllSelected = () => {
    if (stagedAssignments.length === 0) return;
    onBatchAssignTasks?.(stagedAssignments);
    setSelectedEmpByTask((prev) => {
      const next = { ...prev };
      stagedAssignments.forEach((a) => delete next[a.taskId]);
      return next;
    });
    setStatusBanner(`Assigned ${stagedAssignments.length} task(s) to the selected employees.`);
  };

  const handleUnassignedExcelUpload = async (file) => {
    if (!file) return;
    setUploadError('');
    setUploading(true);
    try {
      const parsed = await parseTaskUploadFile(file, safeProjects, safeEmployees, { unassignedOnly: true });
      const valid = parsed.filter((r) => r.issues.length === 0);
      if (valid.length === 0) {
        setUploadError('No valid task rows found (check that Task Title and Project match your workspace).');
        return;
      }
      onUploadUnassignedTasks?.(valid);
      setStatusBanner(
        `Uploaded ${valid.length} unassigned task(s) from "${file.name}". Assign employees manually below.`
      );
      setShowUploadPanel(false);
      setPage(1);
    } catch (err) {
      setUploadError(err?.message || 'Unable to parse the selected Excel file.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900">Upload Tasks Assign</h3>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-extrabold">
                {unassignedTasks.length} Unassigned
              </span>
            </div>
            <p className="text-[11.5px] text-slate-500 mt-0.5">
              All uploaded tasks without employee names are listed below with complete details. Select and assign employees manually whenever required.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowUploadPanel((v) => !v);
                setUploadError('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer"
            >
              <Icon name="plus" className="w-3.5 h-3.5" />
              {showUploadPanel ? 'Hide Excel Upload' : 'Upload Unassigned Excel'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <Icon name="x" className="w-5 h-5" />
            </button>
          </div>
        </div>

        {showUploadPanel && (
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200/80 space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">
                Upload Excel sheet without Employee Names (.xlsx / .csv) — tasks appear immediately in the list below
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadTaskBulkTemplate(safeProjects, safeEmployees, { unassignedOnly: true })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Icon name="download" className="w-3.5 h-3.5" />
                  Download Template (.xlsx)
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {uploading ? 'Uploading...' : 'Choose Excel File to Upload'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    if (picked) handleUnassignedExcelUpload(picked);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
            {uploadError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                {uploadError}
              </div>
            )}
          </div>
        )}

        <div className="px-5 py-3 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[190px] max-w-xs">
              <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search Task ID, title, project, creator..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <select
              aria-label="Filter unassigned by project"
              value={projectFilter}
              onChange={(e) => {
                setProjectFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
            >
              <option value="ALL">All Projects</option>
              <option value="NONE">No Project (—)</option>
              {safeProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {safeText(p.code)} • {safeText(p.name)}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter unassigned by priority"
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
            >
              <option value="ALL">All Priorities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <button
            type="button"
            disabled={stagedAssignments.length === 0}
            onClick={handleAssignAllSelected}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            <Icon name="check" className="w-3.5 h-3.5" />
            Assign Selected ({stagedAssignments.length})
          </button>
        </div>

        {statusBanner && (
          <div className="mx-5 mt-3 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700 flex items-center justify-between gap-2 shrink-0">
            <span>{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner('')}
              className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              <Icon name="x" className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="p-5 overflow-y-auto flex-1">
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200 text-[10px]">
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">Task ID</th>
                  <th className="px-3 py-2.5">Complete Task Details</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Project</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Expected</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Select &amp; Assign Employee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-slate-400 text-xs">
                      {unassignedTasks.length === 0
                        ? 'All tasks have employees assigned.'
                        : 'No unassigned tasks match the current search or filters.'}
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((t) => {
                    const proj = safeProjects.find((p) => p.id === t.projectId);
                    const creatorLabel =
                      safeText(t.createdByName) ||
                      safeText(
                        safeUsers.find(
                          (u) =>
                            safeText(u.username).toLowerCase() === safeText(t.createdBy).toLowerCase() ||
                            safeText(u.fullName).toLowerCase() === safeText(t.createdBy).toLowerCase()
                        )?.fullName
                      ) ||
                      safeText(t.createdBy, '—');
                    const chosenEmpId = selectedEmpByTask[t.id] || '';
                    return (
                      <tr key={t.id} className="hover:bg-slate-50/70 align-top">
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div style={{ color: 'var(--tf-primary)' }} className="font-mono font-bold">
                            {safeText(t.code)}
                          </div>
                          <div className="mt-1">
                            <PriorityBadge priority={t.priority} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 min-w-[260px] max-w-[440px]">
                          <div className="font-bold text-slate-900 leading-snug whitespace-normal break-words">
                            {safeText(t.title)}
                          </div>
                          {t.description && (
                            <div className="text-[10.5px] text-slate-600 mt-1 whitespace-normal break-words">
                              {safeText(t.description)}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500 font-medium mt-1">
                            <span>Created By: {creatorLabel}</span>
                            {t.createdDate && <span>Date: {safeText(t.createdDate)}</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 leading-snug min-w-[140px]">
                          {proj ? (
                            <div>
                              <div className="font-bold text-slate-800">{safeText(proj.code)}</div>
                              <div className="text-[10.5px] text-slate-600">{safeText(proj.name)}</div>
                              {proj.department && (
                                <div className="text-[9.5px] text-slate-400 font-semibold">{safeText(proj.department)}</div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-700 whitespace-nowrap">
                          {formatDurationLabel(t.expectedTime)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <StatusBadge status={t.status || 'Unassigned'} />
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <select
                              aria-label={`Select employee for ${safeText(t.code)}`}
                              value={chosenEmpId}
                              onChange={(e) =>
                                setSelectedEmpByTask((prev) => ({
                                  ...prev,
                                  [t.id]: e.target.value
                                }))
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-800 max-w-[175px]"
                            >
                              <option value="">Select Employee...</option>
                              {safeEmployees.map((emp) => (
                                <option key={emp.id} value={emp.id}>
                                  {safeText(emp.name)}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!chosenEmpId}
                              onClick={() => handleSingleAssign(t)}
                              className="px-3 py-1.5 rounded-lg tf-brand-btn text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                            >
                              Assign
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/70 text-[11px] text-slate-600 shrink-0">
          <div className="font-semibold">
            Showing {filteredUnassigned.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
            {Math.min(safePage * pageSize, filteredUnassigned.length)} of{' '}
            {filteredUnassigned.length.toLocaleString()} unassigned task{filteredUnassigned.length === 1 ? '' : 's'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Unassigned rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <span className="font-bold text-slate-800">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ml-2 px-4 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskDetailsDrawer({
  task,
  project,
  employees = [],
  currentUser,
  onClose,
  onTaskStatusChange,
  onApproveTask,
  onRescheduleTask,
  onUpdateTask
}) {
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const [checkText, setCheckText] = useState('');
  const [commentText, setCommentText] = useState('');
  const [rescheduleOpen, setRescheduleOpen] = useState(false);

  if (!task) return null;

  const isAdminOrTL =
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'Manager' ||
    currentUser?.role === 'Team Leader';
  const isAssignee =
    task.assigneeId === currentUser?.employeeId ||
    safeText(task.assigneeName).toLowerCase() === safeText(currentUser?.fullName).toLowerCase();

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex justify-end"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white h-full overflow-y-auto p-5 shadow-2xl border-l border-slate-200 space-y-4"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-mono text-xs font-extrabold">
              {safeText(task.code)}
            </span>
            <StatusBadge status={task.status} />
            {task.approvalStatus && <StatusBadge status={task.approvalStatus} />}
            <PriorityBadge priority={task.priority} />
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-lg">
            <Icon name="x" className="w-5 h-5" />
          </button>
        </div>

        <div>
          <h2 className="text-lg font-black text-slate-900">{safeText(task.title)}</h2>
          <p className="text-xs text-slate-500 mt-1">{safeText(task.description)}</p>
        </div>

        <div className="grid grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/70 text-xs">
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-400">Project</div>
            <div className="font-bold text-slate-900 mt-0.5">
              {project ? `${safeText(project.code)} • ${safeText(project.name)}` : safeText(task.projectId)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-400">Assignee</div>
            {isAdminOrTL && !['Open', 'Processing', 'Solution Provided', 'Close'].includes(safeText(task.status)) ? (
              <select
                aria-label="Assign employee in drawer"
                value={safeText(task.assigneeId)}
                onChange={(e) => {
                  const emp = safeEmployees.find((item) => item.id === e.target.value);
                  onUpdateTask?.(task.id, {
                    assigneeId: emp?.id || '',
                    assigneeName: safeText(emp?.name, 'Unassigned'),
                    status: emp?.id ? (task.status === 'Unassigned' ? 'Assigned' : task.status) : 'Unassigned'
                  });
                }}
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900"
              >
                <option value="">Unassigned (Assign later)</option>
                {safeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {safeText(emp.name)}
                  </option>
                ))}
              </select>
            ) : (
              <div className="font-bold text-slate-900 mt-0.5">{safeText(task.assigneeName, 'Unassigned')}</div>
            )}
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-400">Expected Time</div>
            <div className="font-extrabold text-slate-900 mt-0.5">
              {formatDurationLabel(task.expectedTime)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-400">Work Done Time</div>
            <div className="font-extrabold mt-0.5">
              {task.workDoneTime ? (() => {
                const expMins = durationToMinutes(task.expectedTime);
                const doneMins = durationToMinutes(task.workDoneTime);
                const isOvertime = expMins > 0 && doneMins > expMins;
                return (
                  <span className={isOvertime ? 'text-rose-600' : 'text-emerald-600'}>
                    {formatDurationLabel(task.workDoneTime)}
                  </span>
                );
              })() : (
                <span className="text-indigo-600">In Progress</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {isAssignee && task.status === 'Assigned' && (
            <button
              type="button"
              onClick={() => onTaskStatusChange?.(task.id, 'Open')}
              className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold cursor-pointer"
            >
              Mark Open
            </button>
          )}
          {isAssignee && task.status === 'Open' && (
            <button
              type="button"
              onClick={() => onTaskStatusChange?.(task.id, 'Processing')}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
            >
              Start Processing
            </button>
          )}
          {isAssignee && task.status === 'Processing' && (
            <button
              type="button"
              onClick={() => onTaskStatusChange?.(task.id, 'Solution Provided')}
              className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold cursor-pointer"
            >
              Solution Provided
            </button>
          )}
          {isAdminOrTL && task.status === 'Solution Provided' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setRescheduleOpen(false);
                  onTaskStatusChange?.(task.id, 'Close');
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Close Task
              </button>
              <button
                type="button"
                onClick={() => setRescheduleOpen((prev) => !prev)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
              >
                Reschedule
              </button>
            </>
          )}
        </div>

        {rescheduleOpen && isAdminOrTL && task.status === 'Solution Provided' && (
          <RescheduleTimeBox
            title={`Reschedule Task (${safeText(task.code)})`}
            currentDeadline={task.expectedTime}
            onConfirm={(hhmm) => {
              onRescheduleTask?.(task.id, hhmm);
              setRescheduleOpen(false);
            }}
            onCancel={() => setRescheduleOpen(false)}
          />
        )}

        {Array.isArray(task.rescheduleHistory) && task.rescheduleHistory.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold uppercase text-sky-700">
                Reschedule History ({task.rescheduleHistory.length})
              </span>
              <StatusBadge status="Rescheduled" />
            </div>
            <div className="space-y-1.5">
              {task.rescheduleHistory.map((h, idx) => (
                <div key={h.id || idx} className="p-2.5 rounded-xl bg-white border border-sky-200 text-[11px] space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900">
                      #{h.attempt || task.rescheduleHistory.length - idx} • Rescheduled On: {safeText(h.rescheduledOn)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-mono font-bold text-[10px]">
                      +{safeText(h.additionalTime)}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Updated Deadline: <span className="font-bold text-sky-700">{safeText(h.updatedDeadlineAt || h.rescheduledDeadline)}</span> • By {safeText(h.managerName)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="text-[11px] font-extrabold uppercase text-slate-400">Checklist</div>
          {(Array.isArray(task.checklist) ? task.checklist : []).map((item) => (
            <label
              key={item.id}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs cursor-pointer"
            >
              <input
                type="checkbox"
                checked={!!item.done}
                onChange={() =>
                  onUpdateTask?.(task.id, {
                    checklist: (Array.isArray(task.checklist) ? task.checklist : []).map((c) =>
                      c.id === item.id ? { ...c, done: !c.done } : c
                    )
                  })
                }
              />
              <span className={item.done ? 'line-through text-slate-400' : 'text-slate-700 font-medium'}>
                {safeText(item.text)}
              </span>
            </label>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!checkText.trim()) return;
              onUpdateTask?.(task.id, {
                checklist: [
                  ...(Array.isArray(task.checklist) ? task.checklist : []),
                  { id: `chk-${Date.now()}`, text: checkText.trim(), done: false }
                ]
              });
              setCheckText('');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={checkText}
              onChange={(e) => setCheckText(e.target.value)}
              placeholder="Add checklist step..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">
              Add
            </button>
          </form>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-extrabold uppercase text-slate-400">Comments</div>
          {(Array.isArray(task.comments) ? task.comments : []).map((c) => (
            <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
              <div className="flex justify-between">
                <span className="font-bold text-slate-800">{safeText(c.author)}</span>
                <span className="text-[11px] text-slate-400">{safeText(c.time)}</span>
              </div>
              <p className="text-slate-600 mt-1">{safeText(c.text)}</p>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!commentText.trim()) return;
              onUpdateTask?.(task.id, {
                comments: [
                  ...(Array.isArray(task.comments) ? task.comments : []),
                  {
                    id: `cmt-${Date.now()}`,
                    author: safeText(currentUser?.fullName, 'User'),
                    text: commentText.trim(),
                    time: formatClockNow()
                  }
                ]
              });
              setCommentText('');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Write a comment..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <button type="submit" className="px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold">
              Post
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 11. EMERGENCY TASKS VIEW
// ============================================================================
function EmergencyTaskView({
  currentUser,
  projects = [],
  employees = [],
  emergencyTasks = [],
  nextEmergencyCode,
  onCreateEmergencyTask,
  onApproveEmergencyTask,
  onRescheduleEmergencyTask
}) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const safeEmergency = Array.isArray(emergencyTasks) ? emergencyTasks : [];

  const isAdmin = currentUser?.role === 'Admin' || currentUser?.role === 'Manager';
  const isTL = currentUser?.role === 'Team Leader';
  const isEmployee = currentUser?.role === 'Employee';
  const [modalOpen, setModalOpen] = useState(false);
  const [reschedulingEmg, setReschedulingEmg] = useState(null);

  const [projectId, setProjectId] = useState(safeProjects[0]?.id || '');
  const [title, setTitle] = useState('');
  const [clientLocation, setClientLocation] = useState('');
  const [startTime, setStartTime] = useState('10:30');
  const [endTime, setEndTime] = useState('12:30');

  const scopedRecords = useMemo(() => {
    if (isAdmin || currentUser?.role === 'Manager') return safeEmergency;
    if (isTL) {
      return safeEmergency.filter(
        (e) =>
          e.managerId === currentUser?.employeeId ||
          safeText(e.managerName).toLowerCase() === safeText(currentUser?.fullName).toLowerCase()
      );
    }
    return safeEmergency.filter(
      (e) =>
        e.employeeId === currentUser?.employeeId ||
        safeText(e.employeeName).toLowerCase() === safeText(currentUser?.fullName).toLowerCase()
    );
  }, [safeEmergency, isAdmin, isTL, currentUser]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    const proj = safeProjects.find((p) => p.id === projectId);
    const empRecord = safeEmployees.find(
      (emp) =>
        emp.id === currentUser?.employeeId ||
        safeText(emp.name).toLowerCase() === safeText(currentUser?.fullName).toLowerCase()
    );
    onCreateEmergencyTask?.({
      projectId: proj?.id || '',
      projectName: proj ? `${safeText(proj.code)} • ${safeText(proj.name)}` : 'General Client Site',
      title: title.trim(),
      clientLocation: clientLocation.trim() || 'Client Site',
      employeeId: empRecord?.id || currentUser?.employeeId || 'EMP-102',
      employeeName: safeText(empRecord?.name || currentUser?.fullName),
      managerId: proj?.projectManagerId || 'EMP-101',
      managerName: safeText(proj?.projectManagerName, 'Karthik Subramanian'),
      startTime,
      endTime,
      workStatus: 'In Progress',
      approvalStatus: 'Pending TL Approval',
      createdAt: formatClockNow()
    });
    setTitle('');
    setClientLocation('');
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-rose-50 text-rose-600">
            <Icon name="alert" className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">Emergency Client Tasks</h2>
            <p className="text-[11.5px] text-slate-500">
              Start urgent client-site tasks immediately while approval routes to the Team Leader.
            </p>
          </div>
        </div>
        {isEmployee && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            <Icon name="plus" className="w-3.5 h-3.5" />
            Log Emergency Work ({safeText(nextEmergencyCode)})
          </button>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-[11.5px]">
          <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Client Task &amp; Location</th>
              <th className="px-4 py-3">Project &amp; TL</th>
              <th className="px-4 py-3">Employee &amp; Time</th>
              <th className="px-4 py-3">Work Status</th>
              <th className="px-4 py-3">TL Approval</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {scopedRecords.map((item) => {
              const canDecide =
                (isAdmin || isTL) && safeText(item.approvalStatus).includes('Pending');
              return (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-bold text-rose-600 whitespace-nowrap">{safeText(item.code)}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{safeText(item.title)}</div>
                    <div className="text-[10.5px] text-slate-400">Site: {safeText(item.clientLocation)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800">{safeText(item.projectName)}</div>
                    <div className="text-[10.5px] font-semibold text-indigo-600">
                      TL: {safeText(item.managerName)}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-800">{safeText(item.employeeName)}</div>
                    <div className="text-[10.5px] text-slate-400">
                      {safeText(item.startTime)} - {safeText(item.endTime)}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={item.workStatus} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={item.approvalStatus} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canDecide ? (
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onApproveEmergencyTask?.(item.id)}
                          className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Icon name="check" className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => setReschedulingEmg(item)}
                          className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Reschedule
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-base font-extrabold text-slate-900">
              Log Emergency Client Work ({safeText(nextEmergencyCode)})
            </h3>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Project</label>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                >
                  {safeProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {safeText(p.code)} • {safeText(p.name)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Urgent Task Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Client Site Location *</label>
                <input
                  type="text"
                  required
                  value={clientLocation}
                  onChange={(e) => setClientLocation(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Start Time</label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">End Time</label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold">
                  Submit &amp; Notify TL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reschedulingEmg && (
        <div
          onClick={() => setReschedulingEmg(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200"
          >
            <RescheduleTimeBox
              title={`Reschedule Emergency Task (${safeText(reschedulingEmg.code)})`}
              currentDeadline={reschedulingEmg.endTime}
              onConfirm={(hhmm) => {
                onRescheduleEmergencyTask?.(reschedulingEmg.id, hhmm);
                setReschedulingEmg(null);
              }}
              onCancel={() => setReschedulingEmg(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 12. REPORTS VIEW (DETAILED ANALYTICS + MULTI-FILTERS + EXCEL / PDF / CSV)
// ============================================================================
const INITIAL_REPORT_FILTERS = {
  search: '',
  datePreset: 'ALL',
  fromDate: '',
  toDate: '',
  employee: 'ALL',
  manager: 'ALL',
  projectId: 'ALL',
  department: 'ALL',
  taskStatus: 'ALL',
  projectStatus: 'ALL',
  priority: 'ALL',
  clientId: 'ALL',
  city: 'ALL',
  approvalStatus: 'ALL'
};

function ReportFilterBar({
  filters,
  isOpen = false,
  onToggleOpen,
  onSearchChange,
  onChange,
  onDatePresetChange,
  onApply,
  onReset,
  activeCount = 0,
  hasPendingChanges = false,
  hasAnyValue = false,
  resultLabel = '',
  searchPlaceholder = 'Search records...',
  showDateRange = false,
  employeeOptions = [],
  employeeLabel = 'Employee Name',
  showEmployee = false,
  managerOptions = [],
  managerLabel = 'Manager Name',
  showManager = false,
  projectOptions = [],
  showProject = false,
  departmentOptions = [],
  showDepartment = false,
  statusOptions = [],
  statusField = 'taskStatus',
  statusLabel = 'Task Status',
  showStatus = false,
  showPriority = false,
  clientOptions = [],
  showClient = false,
  cityOptions = [],
  showCity = false,
  approvalOptions = [],
  showApproval = false
}) {
  return (
    <div className="bg-white rounded-2xl p-3.5 sm:p-4 border border-slate-200/80 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search report records"
              value={filters.search}
              onChange={(e) => onSearchChange?.(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          <button
            type="button"
            aria-expanded={isOpen}
            onClick={onToggleOpen}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
              isOpen
                ? 'border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800'
                : activeCount > 0
                ? 'border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-700'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
            }`}
          >
            <Icon name={isOpen ? 'x' : 'filter'} className="w-3.5 h-3.5 text-indigo-600" />
            <span>{isOpen ? 'Close' : 'Filters'}</span>
            {!isOpen && activeCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] leading-none font-extrabold">
                {activeCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {resultLabel && (
            <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold">
              {resultLabel}
            </span>
          )}
          {activeCount > 0 && (
            <span className="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">
              {activeCount} Filter{activeCount === 1 ? '' : 's'} Active
            </span>
          )}
          {activeCount > 0 && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer transition"
            >
              <Icon name="x" className="w-3 h-3" />
              Clear
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
            {showDateRange && (
              <>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Date Range
                  </label>
                  <select
                    aria-label="Date Range Preset"
                    value={filters.datePreset}
                    onChange={(e) => onDatePresetChange(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="ALL">All Dates</option>
                    <option value="today">Today</option>
                    <option value="last7">Last 7 Days</option>
                    <option value="thisMonth">This Month</option>
                    <option value="last30">Last 30 Days</option>
                    <option value="thisQuarter">This Quarter</option>
                    <option value="custom">Custom Range</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    From Date
                  </label>
                  <input
                    type="date"
                    aria-label="From Date"
                    value={filters.fromDate}
                    onChange={(e) => onChange('fromDate', e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    To Date
                  </label>
                  <input
                    type="date"
                    aria-label="To Date"
                    value={filters.toDate}
                    onChange={(e) => onChange('toDate', e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs bg-white"
                  />
                </div>
              </>
            )}

            {showEmployee && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  {employeeLabel}
                </label>
                <select
                  aria-label={`Filter by ${employeeLabel}`}
                  value={filters.employee}
                  onChange={(e) => onChange('employee', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All {employeeLabel === 'Team Leader' ? 'Team Leaders' : 'Employees'}</option>
                  {employeeOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showManager && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  {managerLabel}
                </label>
                <select
                  aria-label={`Filter by ${managerLabel}`}
                  value={filters.manager}
                  onChange={(e) => onChange('manager', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Managers</option>
                  {managerOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showProject && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  Project Name
                </label>
                <select
                  aria-label="Filter by Project Name"
                  value={filters.projectId}
                  onChange={(e) => onChange('projectId', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Projects</option>
                  {projectOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {safeText(p.code)} • {safeText(p.name)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showDepartment && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  Department
                </label>
                <select
                  aria-label="Filter by Department"
                  value={filters.department}
                  onChange={(e) => onChange('department', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Departments</option>
                  {departmentOptions.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showClient && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  Client
                </label>
                <select
                  aria-label="Filter by Client"
                  value={filters.clientId}
                  onChange={(e) => onChange('clientId', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Clients</option>
                  {clientOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {safeText(c.name)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showCity && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  City
                </label>
                <select
                  aria-label="Filter by City"
                  value={filters.city}
                  onChange={(e) => onChange('city', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Cities</option>
                  {cityOptions.map((cty) => (
                    <option key={cty} value={cty}>
                      {cty}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showStatus && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  {statusLabel}
                </label>
                <select
                  aria-label={`Filter by ${statusLabel}`}
                  value={filters[statusField]}
                  onChange={(e) => onChange(statusField, e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Statuses</option>
                  {statusOptions.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showApproval && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  TL Approval
                </label>
                <select
                  aria-label="Filter by TL Approval"
                  value={filters.approvalStatus}
                  onChange={(e) => onChange('approvalStatus', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Approvals</option>
                  {approvalOptions.map((ap) => (
                    <option key={ap} value={ap}>
                      {ap}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showPriority && (
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                  Priority
                </label>
                <select
                  aria-label="Filter by Priority"
                  value={filters.priority}
                  onChange={(e) => onChange('priority', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
                >
                  <option value="ALL">All Priorities</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-500">
              {hasPendingChanges
                ? 'Filter selection changed — click Apply to update report results.'
                : 'Select filter options and click Apply to update the report.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onReset}
                disabled={!hasAnyValue && activeCount === 0}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-bold transition ${
                  hasAnyValue || activeCount > 0
                    ? 'border-slate-200 bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 hover:border-rose-200 cursor-pointer'
                    : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                }`}
              >
                <Icon name="x" className="w-3.5 h-3.5" />
                Clear
              </button>
              <button
                type="button"
                onClick={onApply}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-extrabold shadow-xs cursor-pointer hover:opacity-95 transition"
              >
                <Icon name="check" className="w-3.5 h-3.5" />
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportsView({
  currentUser,
  clients = [],
  projects = [],
  tasks = [],
  emergencyTasks = [],
  employees = [],
  departments = [],
  rescheduleLogs = [],
  passwordChangeLogs = [],
  users = [],
  onAdminResetPassword
}) {
  const safeClients = Array.isArray(clients) ? clients : [];
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeEmergency = Array.isArray(emergencyTasks) ? emergencyTasks : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const safeDepartments = Array.isArray(departments) ? departments : [];
  const safeRescheduleLogs = Array.isArray(rescheduleLogs) ? rescheduleLogs : [];
  const safePasswordChangeLogs = Array.isArray(passwordChangeLogs) ? passwordChangeLogs : [];
  const safeUsers = Array.isArray(users) ? users : [];

  const isAdmin = currentUser?.role === 'Admin';
  const isManager = currentUser?.role === 'Manager';
  const canViewManagerReport = isAdmin || isManager;
  const [activeReport, setActiveReport] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEYS.ACTIVE_REPORT) || 'hub';
    } catch {
      return 'hub';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_REPORT, activeReport);
    } catch {}
  }, [activeReport]);
  const [drillPopup, setDrillPopup] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState(INITIAL_REPORT_FILTERS);
  const [filters, setFilters] = useState(INITIAL_REPORT_FILTERS);
  const [tasksReportPage, setTasksReportPage] = useState(1);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiThinking, setAiThinking] = useState(false);
  const [aiMessages, setAiMessages] = useState(() => [
    {
      id: 'rep-ai-welcome',
      sender: 'bot',
      text: 'Ask me any question about your reports or click "Analyze Current Report". You can type or use the Speak button to ask questions and hear voice answers.',
      speechText:
        'Ask me any question about your reports or click Analyze Current Report. You can type or use the Speak button to ask questions and hear voice answers.',
      time: formatClockNow()
    }
  ]);
  const [voiceAutoSpeak, setVoiceAutoSpeak] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const speechRecRef = useRef(null);

  useEffect(() => {
    setTasksReportPage(1);
  }, [filters, activeReport]);

  useEffect(() => {
    return () => {
      try {
        speechRecRef.current?.stop?.();
      } catch {}
      stopVoiceReply();
    };
  }, []);
  const [historyPopupTask, setHistoryPopupTask] = useState(null);
  const [empReschPopup, setEmpReschPopup] = useState(null);
  const [adminResetTarget, setAdminResetTarget] = useState(null);
  const [adminResetNewPass, setAdminResetNewPass] = useState('');
  const [adminResetConfirmPass, setAdminResetConfirmPass] = useState('');
  const [adminResetShowPass, setAdminResetShowPass] = useState(false);
  const [adminResetError, setAdminResetError] = useState('');
  const [adminResetSuccess, setAdminResetSuccess] = useState('');
  const [adminResetBusy, setAdminResetBusy] = useState(false);

  const openAdminResetModal = (rec) => {
    if (!isAdmin || typeof onAdminResetPassword !== 'function') return;
    setAdminResetTarget(rec);
    setAdminResetNewPass('');
    setAdminResetConfirmPass('');
    setAdminResetShowPass(false);
    setAdminResetError('');
    setAdminResetSuccess('');
    setAdminResetBusy(false);
  };

  const handleSubmitAdminPasswordReset = async (e) => {
    e.preventDefault();
    if (!isAdmin || !adminResetTarget || typeof onAdminResetPassword !== 'function') return;
    setAdminResetError('');
    setAdminResetSuccess('');
    if (adminResetNewPass.trim().length < 4) {
      setAdminResetError('New password must be at least 4 characters.');
      return;
    }
    if (adminResetNewPass !== adminResetConfirmPass) {
      setAdminResetError('New Password and Confirm Password do not match.');
      return;
    }
    setAdminResetBusy(true);
    try {
      const result = await onAdminResetPassword(adminResetTarget, adminResetNewPass);
      if (result && result.success === false) {
        setAdminResetError(result.message || 'Unable to reset password.');
        return;
      }
      setAdminResetSuccess(
        `Password securely reset for ${safeText(adminResetTarget.employeeName)} (${safeText(adminResetTarget.userId)}).`
      );
      setAdminResetNewPass('');
      setAdminResetConfirmPass('');
      window.setTimeout(() => {
        setAdminResetTarget(null);
        setAdminResetSuccess('');
      }, 1100);
    } finally {
      setAdminResetBusy(false);
    }
  };

  useEffect(() => {
    if (activeReport === 'managers' && !isAdmin && !isManager) {
      setActiveReport('hub');
    }
    if (activeReport === 'manager_level' && !canViewManagerReport) {
      setActiveReport('hub');
    }
    if (activeReport === 'password_changes' && !isAdmin) {
      setActiveReport('hub');
    }
  }, [activeReport, isAdmin, isManager, canViewManagerReport]);

  const resetFilters = () => {
    setDraftFilters(INITIAL_REPORT_FILTERS);
    setFilters(INITIAL_REPORT_FILTERS);
  };

  const applyFilters = () => {
    setFilters(draftFilters);
  };

  const switchReport = (key) => {
    if (key === 'managers' && !isAdmin && !isManager) return;
    if (key === 'manager_level' && !canViewManagerReport) return;
    if (key === 'password_changes' && !isAdmin) return;
    setActiveReport(key);
    setFiltersOpen(false);
    resetFilters();
  };

  const handleSearchChange = (value) => {
    setDraftFilters((prev) => ({ ...prev, search: value }));
    setFilters((prev) => ({ ...prev, search: value }));
  };

  const handleFilterChange = (field, value) => {
    setDraftFilters((prev) => {
      if (field === 'fromDate' || field === 'toDate') {
        const nextFrom = field === 'fromDate' ? value : prev.fromDate;
        const nextTo = field === 'toDate' ? value : prev.toDate;
        return {
          ...prev,
          [field]: value,
          datePreset: !nextFrom && !nextTo ? 'ALL' : 'custom'
        };
      }
      return { ...prev, [field]: value };
    });
  };

  const handleDatePresetChange = (preset) => {
    if (preset === 'ALL') {
      setDraftFilters((prev) => ({ ...prev, datePreset: 'ALL', fromDate: '', toDate: '' }));
      return;
    }
    if (preset === 'custom') {
      setDraftFilters((prev) => ({ ...prev, datePreset: 'custom' }));
      return;
    }
    const { fromDate, toDate } = getDateRangeFromPreset(preset);
    setDraftFilters((prev) => ({ ...prev, datePreset: preset, fromDate, toDate }));
  };

  const hasDraftValues = useMemo(() => {
    return Object.keys(INITIAL_REPORT_FILTERS).some((k) => draftFilters[k] !== INITIAL_REPORT_FILTERS[k]);
  }, [draftFilters]);

  const hasPendingFilterChanges = useMemo(() => {
    return Object.keys(INITIAL_REPORT_FILTERS).some((k) => k !== 'search' && draftFilters[k] !== filters[k]);
  }, [draftFilters, filters]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.search.trim()) count += 1;
    if (filters.fromDate || filters.toDate) count += 1;
    if (filters.employee !== 'ALL') count += 1;
    if (filters.manager !== 'ALL') count += 1;
    if (filters.projectId !== 'ALL') count += 1;
    if (filters.department !== 'ALL') count += 1;
    if (filters.taskStatus !== 'ALL') count += 1;
    if (filters.projectStatus !== 'ALL') count += 1;
    if (filters.priority !== 'ALL') count += 1;
    if (filters.clientId !== 'ALL') count += 1;
    if (filters.city !== 'ALL') count += 1;
    if (filters.approvalStatus !== 'ALL') count += 1;
    return count;
  }, [filters]);

  const activeFilterSummary = useMemo(() => {
    const parts = [];
    if (filters.search.trim()) parts.push(`Search: "${filters.search.trim()}"`);
    if (filters.fromDate) parts.push(`From: ${filters.fromDate}`);
    if (filters.toDate) parts.push(`To: ${filters.toDate}`);
    if (filters.employee !== 'ALL') parts.push(`Employee/TL: ${filters.employee}`);
    if (filters.manager !== 'ALL') parts.push(`Manager: ${filters.manager}`);
    if (filters.projectId !== 'ALL') {
      const p = safeProjects.find((pr) => pr.id === filters.projectId);
      parts.push(`Project: ${p ? `${p.code} ${p.name}` : filters.projectId}`);
    }
    if (filters.department !== 'ALL') parts.push(`Department: ${filters.department}`);
    if (filters.clientId !== 'ALL') {
      const c = safeClients.find((cl) => cl.id === filters.clientId);
      parts.push(`Client: ${c ? c.name : filters.clientId}`);
    }
    if (filters.city !== 'ALL') parts.push(`City: ${filters.city}`);
    if (filters.taskStatus !== 'ALL') parts.push(`Status: ${filters.taskStatus}`);
    if (filters.projectStatus !== 'ALL') parts.push(`Project Status: ${filters.projectStatus}`);
    if (filters.approvalStatus !== 'ALL') parts.push(`Approval: ${filters.approvalStatus}`);
    if (filters.priority !== 'ALL') parts.push(`Priority: ${filters.priority}`);
    return parts.length > 0 ? parts.join(' | ') : 'All Records';
  }, [filters, safeProjects, safeClients]);

  const departmentOptions = useMemo(() => {
    const set = new Set();
    safeDepartments.forEach((d) => d?.name && set.add(d.name));
    safeProjects.forEach((p) => p?.department && set.add(p.department));
    safeEmployees.forEach((e) => e?.department && set.add(e.department));
    return Array.from(set).sort();
  }, [safeDepartments, safeProjects, safeEmployees]);

  const employeeNameOptions = useMemo(
    () => Array.from(new Set(safeEmployees.map((e) => safeText(e.name)).filter(Boolean))).sort(),
    [safeEmployees]
  );

  const passwordEmployeeOptions = useMemo(() => {
    const set = new Set(employeeNameOptions);
    safeUsers.forEach((u) => u?.fullName && set.add(safeText(u.fullName)));
    safePasswordChangeLogs.forEach((l) => l?.employeeName && set.add(safeText(l.employeeName)));
    return Array.from(set).sort();
  }, [employeeNameOptions, safeUsers, safePasswordChangeLogs]);

  const passwordDepartmentOptions = useMemo(() => {
    const set = new Set(departmentOptions);
    safePasswordChangeLogs.forEach((l) => l?.department && set.add(safeText(l.department)));
    return Array.from(set).sort();
  }, [departmentOptions, safePasswordChangeLogs]);

  const tlEmployeeList = useMemo(
    () =>
      safeEmployees.filter(
        (emp) =>
          safeText(emp.designation).toLowerCase().includes('team leader') ||
          safeProjects.some((p) => p.projectManagerId === emp.id || p.projectManagerName === emp.name)
      ),
    [safeEmployees, safeProjects]
  );

  const tlNameOptions = useMemo(
    () => Array.from(new Set(tlEmployeeList.map((e) => safeText(e.name)).filter(Boolean))).sort(),
    [tlEmployeeList]
  );

  const managerEmployeeList = useMemo(
    () =>
      safeEmployees.filter(
        (emp) =>
          !safeText(emp.designation).toLowerCase().includes('team leader') &&
          (safeText(emp.designation).toLowerCase().includes('manager') ||
            safeEmployees.some((sub) => sub.managerId === emp.id))
      ),
    [safeEmployees]
  );

  const cityOptions = useMemo(
    () => Array.from(new Set(safeClients.map((c) => safeText(c.city)).filter(Boolean))).sort(),
    [safeClients]
  );

  const resolveTaskDate = (t) => {
    const proj = safeProjects.find((p) => p.id === t.projectId);
    return (
      safeText(t.createdDate) ||
      safeText(t.rescheduledDate) ||
      (t.openedTimestamp ? new Date(t.openedTimestamp).toLocaleDateString('en-CA') : '') ||
      safeText(proj?.startDate)
    );
  };

  const resolveTaskDepartment = (t) => {
    const proj = safeProjects.find((p) => p.id === t.projectId);
    const emp = safeEmployees.find(
      (e) =>
        e.id === t.assigneeId ||
        safeText(e.name).toLowerCase() === safeText(t.assigneeName).toLowerCase()
    );
    return safeText(proj?.department || emp?.department);
  };

  const allRescheduleRecords = useMemo(() => {
    const seenTaskIds = new Set();
    const list = safeRescheduleLogs.map((entry) => {
      const liveTask = safeTasks.find((t) => t.id === entry.taskId || t.code === entry.taskCode);
      const proj = safeProjects.find((p) => p.id === (entry.projectId || liveTask?.projectId));
      const emp = safeEmployees.find(
        (e) =>
          e.id === (entry.employeeId || liveTask?.assigneeId) ||
          safeText(e.name).toLowerCase() === safeText(entry.employeeName || liveTask?.assigneeName).toLowerCase()
      );
      if (liveTask?.id) seenTaskIds.add(liveTask.id);
      if (entry.taskId) seenTaskIds.add(entry.taskId);
      const fallbackDate = safeText(entry.rescheduledDate || liveTask?.rescheduledDate);
      const fallbackTime = safeText(entry.rescheduledTime || liveTask?.rescheduledAt);
      const rescheduledOn =
        safeText(entry.rescheduledOn) ||
        (fallbackDate ? `${fallbackDate.split('-').reverse().join('-')}, ${fallbackTime || '—'}` : '—');
      return {
        ...entry,
        taskCode: safeText(entry.taskCode || liveTask?.code || entry.taskId),
        taskTitle: safeText(entry.taskTitle || liveTask?.title, 'Task'),
        employeeId: safeText(entry.employeeId || liveTask?.assigneeId),
        employeeName: safeText(entry.employeeName || liveTask?.assigneeName, '—'),
        projectId: safeText(entry.projectId || liveTask?.projectId),
        projectName:
          safeText(entry.projectName) ||
          (proj ? `${safeText(proj.code)} • ${safeText(proj.name)}` : '—'),
        department: safeText(proj?.department || emp?.department),
        priority: safeText(liveTask?.priority || entry.priority, 'Medium'),
        originalDeadline: safeText(entry.originalDeadline || liveTask?.originalDeadline, '0:00'),
        previousDeadlineAt: safeText(entry.previousDeadlineAt),
        rescheduledDeadline: safeText(entry.rescheduledDeadline || liveTask?.expectedTime, '0:00'),
        updatedDeadlineAt: safeText(entry.updatedDeadlineAt || liveTask?.updatedDeadlineAt),
        additionalTime: safeText(entry.additionalTime || liveTask?.additionalTime, '00:00'),
        managerName: safeText(entry.managerName || liveTask?.rescheduledBy, 'Manager'),
        rescheduledDate: fallbackDate,
        rescheduledTime: fallbackTime,
        rescheduledOn,
        attemptNumber: entry.attemptNumber || 1,
        currentStatus: safeText(liveTask?.status || entry.status, 'Processing')
      };
    });

    safeTasks.forEach((t) => {
      if (
        (t.isRescheduled || t.approvalStatus === 'Rescheduled' || t.additionalTime) &&
        !seenTaskIds.has(t.id)
      ) {
        const proj = safeProjects.find((p) => p.id === t.projectId);
        const emp = safeEmployees.find(
          (e) =>
            e.id === t.assigneeId ||
            safeText(e.name).toLowerCase() === safeText(t.assigneeName).toLowerCase()
        );
        const addedMins = durationToMinutes(t.additionalTime || '00:00');
        const origMins = Math.max(0, durationToMinutes(t.expectedTime) - addedMins);
        const rDate = safeText(t.rescheduledDate, new Date().toLocaleDateString('en-CA'));
        const rTime = safeText(t.rescheduledAt, formatClockNow());
        list.push({
          id: `RSC-TASK-${t.id}`,
          taskId: t.id,
          taskCode: safeText(t.code),
          taskTitle: safeText(t.title),
          employeeId: safeText(t.assigneeId),
          employeeName: safeText(t.assigneeName, '—'),
          projectId: safeText(t.projectId),
          projectName: proj ? `${safeText(proj.code)} • ${safeText(proj.name)}` : safeText(t.projectId, '—'),
          department: safeText(proj?.department || emp?.department),
          priority: safeText(t.priority, 'Medium'),
          originalDeadline: safeText(t.originalDeadline || minutesToHHMM(origMins)),
          previousDeadlineAt: '',
          rescheduledDeadline: safeText(t.expectedTime),
          updatedDeadlineAt: safeText(t.updatedDeadlineAt),
          additionalTime: safeText(t.additionalTime, '00:00'),
          managerName: safeText(t.rescheduledBy, 'Manager'),
          rescheduledDate: rDate,
          rescheduledTime: rTime,
          rescheduledOn: safeText(t.rescheduledOn) || `${rDate.split('-').reverse().join('-')}, ${rTime}`,
          attemptNumber: t.rescheduleCount || 1,
          currentStatus: safeText(t.status, 'Processing')
        });
      }
    });

    return list;
  }, [safeRescheduleLogs, safeTasks, safeProjects, safeEmployees]);

  // 1. Filtered Task Execution Report
  const filteredTasksReport = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return safeTasks.filter((t) => {
      const proj = safeProjects.find((p) => p.id === t.projectId);
      const dept = resolveTaskDepartment(t);
      const tDate = resolveTaskDate(t);
      if (!isDateInRange(tDate, filters.fromDate, filters.toDate)) return false;
      if (filters.employee !== 'ALL' && safeText(t.assigneeName) !== filters.employee) return false;
      if (filters.projectId !== 'ALL' && t.projectId !== filters.projectId) return false;
      if (filters.department !== 'ALL' && dept !== filters.department) return false;
      if (filters.taskStatus !== 'ALL' && t.status !== filters.taskStatus) return false;
      if (filters.priority !== 'ALL' && t.priority !== filters.priority) return false;
      if (
        q &&
        !safeText(t.code).toLowerCase().includes(q) &&
        !safeText(t.title).toLowerCase().includes(q) &&
        !safeText(t.assigneeName).toLowerCase().includes(q) &&
        !safeText(proj?.name).toLowerCase().includes(q) &&
        !safeText(proj?.code).toLowerCase().includes(q) &&
        !dept.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeTasks, safeProjects, safeEmployees, filters]);

  // 2. Filtered Reschedule Report
  const filteredRescheduleRecords = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return allRescheduleRecords.filter((rec) => {
      if (filters.employee !== 'ALL' && rec.employeeName !== filters.employee) return false;
      if (filters.projectId !== 'ALL' && rec.projectId !== filters.projectId) return false;
      if (filters.manager !== 'ALL' && rec.managerName !== filters.manager) return false;
      if (filters.department !== 'ALL' && rec.department !== filters.department) return false;
      if (filters.taskStatus !== 'ALL' && rec.currentStatus !== filters.taskStatus) return false;
      if (filters.priority !== 'ALL' && rec.priority !== filters.priority) return false;
      if (!isDateInRange(rec.rescheduledDate, filters.fromDate, filters.toDate)) return false;
      if (
        q &&
        !safeText(rec.taskCode).toLowerCase().includes(q) &&
        !safeText(rec.taskTitle).toLowerCase().includes(q) &&
        !safeText(rec.employeeName).toLowerCase().includes(q) &&
        !safeText(rec.projectName).toLowerCase().includes(q) &&
        !safeText(rec.managerName).toLowerCase().includes(q) &&
        !safeText(rec.department).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allRescheduleRecords, filters]);

  // 3. Filtered Project Report
  const filteredProjectsReport = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return safeProjects.filter((p) => {
      if (!isSpanInRange(p.startDate, p.endDate, filters.fromDate, filters.toDate)) return false;
      if (filters.projectId !== 'ALL' && p.id !== filters.projectId) return false;
      if (filters.employee !== 'ALL' && safeText(p.projectManagerName) !== filters.employee) return false;
      if (filters.department !== 'ALL' && safeText(p.department) !== filters.department) return false;
      if (filters.clientId !== 'ALL' && p.clientId !== filters.clientId) return false;
      if (filters.projectStatus !== 'ALL' && p.status !== filters.projectStatus) return false;
      if (
        q &&
        !safeText(p.code).toLowerCase().includes(q) &&
        !safeText(p.name).toLowerCase().includes(q) &&
        !safeText(p.clientName).toLowerCase().includes(q) &&
        !safeText(p.domain).toLowerCase().includes(q) &&
        !safeText(p.country).toLowerCase().includes(q) &&
        !safeText(p.projectManagerName).toLowerCase().includes(q) &&
        !safeText(p.department).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeProjects, filters]);

  // 4. Filtered Completed Projects Report
  const filteredCompletedProjects = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return safeProjects.filter((p) => {
      if (p.status !== 'Completed') return false;
      if (!isDateInRange(p.endDate || p.startDate, filters.fromDate, filters.toDate)) return false;
      if (filters.projectId !== 'ALL' && p.id !== filters.projectId) return false;
      if (filters.employee !== 'ALL' && safeText(p.projectManagerName) !== filters.employee) return false;
      if (filters.department !== 'ALL' && safeText(p.department) !== filters.department) return false;
      if (filters.clientId !== 'ALL' && p.clientId !== filters.clientId) return false;
      if (
        q &&
        !safeText(p.code).toLowerCase().includes(q) &&
        !safeText(p.name).toLowerCase().includes(q) &&
        !safeText(p.clientName).toLowerCase().includes(q) &&
        !safeText(p.domain).toLowerCase().includes(q) &&
        !safeText(p.projectManagerName).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeProjects, filters]);

  // 5. Filtered Client Report
  const filteredClientsReport = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return safeClients.filter((c) => {
      const linkedProjs = safeProjects.filter(
        (p) =>
          p.clientId === c.id ||
          safeText(p.clientName).toLowerCase() === safeText(c.name).toLowerCase()
      );
      if (filters.projectId !== 'ALL' && !linkedProjs.some((p) => p.id === filters.projectId)) {
        return false;
      }
      if (
        filters.department !== 'ALL' &&
        !linkedProjs.some((p) => safeText(p.department) === filters.department)
      ) {
        return false;
      }
      if (filters.taskStatus !== 'ALL' && safeText(c.status, 'Active') !== filters.taskStatus) {
        return false;
      }
      if (filters.city !== 'ALL' && safeText(c.city) !== filters.city) return false;
      if (
        q &&
        !safeText(c.id).toLowerCase().includes(q) &&
        !safeText(c.name).toLowerCase().includes(q) &&
        !safeText(c.contactPerson).toLowerCase().includes(q) &&
        !safeText(c.city).toLowerCase().includes(q) &&
        !safeText(c.gstin).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeClients, safeProjects, filters]);

  // 6. Filtered Emergency Tasks Report
  const filteredEmergencyReport = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const fallbackToday = new Date().toLocaleDateString('en-CA');
    return safeEmergency.filter((e) => {
      const proj = safeProjects.find((p) => p.id === e.projectId);
      const emp = safeEmployees.find(
        (item) =>
          item.id === e.employeeId ||
          safeText(item.name).toLowerCase() === safeText(e.employeeName).toLowerCase()
      );
      const dept = safeText(proj?.department || emp?.department);
      const emgDate = safeText(e.createdDate, fallbackToday);
      if (!isDateInRange(emgDate, filters.fromDate, filters.toDate)) return false;
      if (filters.employee !== 'ALL' && safeText(e.employeeName) !== filters.employee) return false;
      if (filters.projectId !== 'ALL' && e.projectId !== filters.projectId) return false;
      if (filters.department !== 'ALL' && dept !== filters.department) return false;
      if (filters.approvalStatus !== 'ALL' && e.approvalStatus !== filters.approvalStatus) return false;
      if (filters.taskStatus !== 'ALL' && e.workStatus !== filters.taskStatus) return false;
      if (
        q &&
        !safeText(e.code).toLowerCase().includes(q) &&
        !safeText(e.title).toLowerCase().includes(q) &&
        !safeText(e.employeeName).toLowerCase().includes(q) &&
        !safeText(e.clientLocation).toLowerCase().includes(q) &&
        !safeText(e.projectName).toLowerCase().includes(q) &&
        !safeText(e.managerName).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeEmergency, safeProjects, safeEmployees, filters]);

  // 6b. Filtered Password Change History Report (Admin Only, newest first)
  const latestPasswordMetaByUser = useMemo(() => {
    const map = new Map();
    [...safePasswordChangeLogs]
      .sort((a, b) => (Number(b.timestampMs) || 0) - (Number(a.timestampMs) || 0))
      .forEach((rec) => {
        const key = safeText(rec.userId || rec.accountId).trim().toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, rec);
        }
      });
    return map;
  }, [safePasswordChangeLogs]);

  const enrichedPasswordChangeLogs = useMemo(() => {
    if (!isAdmin) return [];
    return [...safePasswordChangeLogs]
      .sort((a, b) => (Number(b.timestampMs) || 0) - (Number(a.timestampMs) || 0))
      .map((rec) => {
        const matchedUser = safeUsers.find(
          (u) =>
            (rec.accountId && u.id === rec.accountId) ||
            safeText(u.username).trim().toLowerCase() === safeText(rec.userId).trim().toLowerCase()
        );
        const currentPasswordStatus = matchedUser
          ? matchedUser.status !== 'Inactive' && Boolean(matchedUser.hasActivePassword)
            ? 'Active'
            : 'Inactive'
          : 'Inactive';
        const latestRec = latestPasswordMetaByUser.get(safeText(rec.userId || rec.accountId).trim().toLowerCase());
        const lastChangedDate =
          safeText(latestRec?.date) || safeText(matchedUser?.lastPasswordChangedDate) || safeText(rec.date);
        const lastChangedTime =
          safeText(latestRec?.time) || safeText(matchedUser?.lastPasswordChangedTime) || safeText(rec.time);
        const lastChangedDisplay = lastChangedDate
          ? `${lastChangedDate}${lastChangedTime ? ` • ${lastChangedTime}` : ''}`
          : '—';
        return {
          ...rec,
          currentPasswordStatus,
          lastChangedDate,
          lastChangedTime,
          lastChangedDisplay
        };
      });
  }, [isAdmin, safePasswordChangeLogs, safeUsers, latestPasswordMetaByUser]);

  const filteredPasswordChangeLogs = useMemo(() => {
    if (!isAdmin) return [];
    const q = filters.search.trim().toLowerCase();
    return enrichedPasswordChangeLogs.filter((rec) => {
      if (!isDateInRange(rec.date, filters.fromDate, filters.toDate)) return false;
      if (filters.employee !== 'ALL' && safeText(rec.employeeName) !== filters.employee) return false;
      if (filters.department !== 'ALL' && safeText(rec.department) !== filters.department) return false;
      if (
        q &&
        !safeText(rec.employeeName).toLowerCase().includes(q) &&
        !safeText(rec.userId).toLowerCase().includes(q) &&
        !safeText(rec.department).toLowerCase().includes(q) &&
        !safeText(rec.actionType).toLowerCase().includes(q) &&
        !safeText(rec.currentPasswordStatus).toLowerCase().includes(q) &&
        !safeText(rec.lastChangedDisplay).toLowerCase().includes(q) &&
        !safeText(rec.status).toLowerCase().includes(q) &&
        !safeText(rec.date).toLowerCase().includes(q) &&
        !safeText(rec.time).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [isAdmin, enrichedPasswordChangeLogs, filters]);

  // 7. Filtered Employee Productivity Report
  const filteredEmployeeMetrics = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const hasTaskScopeFilters = Boolean(
      filters.fromDate ||
        filters.toDate ||
        filters.projectId !== 'ALL' ||
        filters.taskStatus !== 'ALL' ||
        filters.priority !== 'ALL'
    );

    return safeEmployees
      .filter((emp) => {
        if (filters.employee !== 'ALL' && safeText(emp.name) !== filters.employee) return false;
        if (filters.department !== 'ALL' && safeText(emp.department) !== filters.department) return false;
        if (
          q &&
          !safeText(emp.name).toLowerCase().includes(q) &&
          !safeText(emp.code || emp.id).toLowerCase().includes(q) &&
          !safeText(emp.designation).toLowerCase().includes(q) &&
          !safeText(emp.department).toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .map((emp) => {
        const eTasks = safeTasks.filter((t) => {
          const isMine =
            t.assigneeId === emp.id ||
            safeText(t.assigneeName).toLowerCase() === safeText(emp.name).toLowerCase();
          if (!isMine) return false;
          if (!isDateInRange(resolveTaskDate(t), filters.fromDate, filters.toDate)) return false;
          if (filters.projectId !== 'ALL' && t.projectId !== filters.projectId) return false;
          if (filters.taskStatus !== 'ALL' && t.status !== filters.taskStatus) return false;
          if (filters.priority !== 'ALL' && t.priority !== filters.priority) return false;
          return true;
        });

        const assignedOpen = eTasks.filter((t) => ['Assigned', 'Open'].includes(t.status));
        const processing = eTasks.filter((t) => t.status === 'Processing');
        const solution = eTasks.filter((t) => t.status === 'Solution Provided');
        const closed = eTasks.filter((t) => t.status === 'Close');
        const completedTasks = [...solution, ...closed];
        const highPriority = eTasks.filter((t) => t.priority === 'High');
        const eEmergency = safeEmergency.filter(
          (emg) =>
            (emg.employeeId === emp.id ||
              safeText(emg.employeeName).toLowerCase() === safeText(emp.name).toLowerCase()) &&
            (filters.projectId === 'ALL' || emg.projectId === filters.projectId)
        );

        const expectedMins = eTasks.reduce((sum, t) => sum + durationToMinutes(t.expectedTime), 0);
        const workDoneMins = eTasks.reduce((sum, t) => sum + durationToMinutes(t.workDoneTime), 0);
        const completedExpectedMins = completedTasks.reduce(
          (sum, t) => sum + durationToMinutes(t.expectedTime),
          0
        );
        const isOvertime = completedExpectedMins > 0 && workDoneMins > completedExpectedMins;
        const completionPct =
          eTasks.length > 0
            ? Math.round(((closed.length + solution.length * 0.8) / eTasks.length) * 100)
            : 0;

        let slaStatus = 'No Logged Work';
        if (workDoneMins > 0) {
          slaStatus = isOvertime ? 'Overtime' : 'On-Time SLA';
        } else if (eTasks.length > 0) {
          slaStatus = 'In Pipeline';
        }

        const empReschedules = allRescheduleRecords.filter((r) => {
          const isMine =
            r.employeeId === emp.id ||
            safeText(r.employeeName).toLowerCase() === safeText(emp.name).toLowerCase();
          if (!isMine) return false;
          if (!isDateInRange(r.rescheduledDate, filters.fromDate, filters.toDate)) return false;
          if (filters.projectId !== 'ALL' && r.projectId !== filters.projectId) return false;
          if (filters.taskStatus !== 'ALL' && r.currentStatus !== filters.taskStatus) return false;
          if (filters.priority !== 'ALL' && r.priority !== filters.priority) return false;
          return true;
        });

        const rescheduledByTask = new Map();
        empReschedules.forEach((rec) => {
          const key = rec.taskCode || rec.taskId;
          if (!rescheduledByTask.has(key)) {
            rescheduledByTask.set(key, {
              taskCode: rec.taskCode,
              taskTitle: rec.taskTitle,
              projectName: rec.projectName,
              currentStatus: rec.currentStatus,
              records: []
            });
          }
          rescheduledByTask.get(key).records.push(rec);
        });
        const rescheduledTaskGroups = Array.from(rescheduledByTask.values());
        const rescheduledTaskCount = rescheduledTaskGroups.length;
        const totalRescheduleCount = empReschedules.length;
        const totalAddedRescheduleMins = empReschedules.reduce(
          (sum, r) => sum + durationToMinutes(r.additionalTime),
          0
        );

        return {
          emp,
          eTasks,
          assignedOpen,
          processing,
          solution,
          closed,
          highPriority,
          eEmergency,
          expectedMins,
          workDoneMins,
          isOvertime,
          completionPct,
          slaStatus,
          empReschedules,
          rescheduledTaskGroups,
          rescheduledTaskCount,
          totalRescheduleCount,
          totalAddedRescheduleMins
        };
      })
      .filter((m) => !hasTaskScopeFilters || m.eTasks.length > 0 || m.rescheduledTaskCount > 0);
  }, [safeEmployees, safeTasks, safeProjects, safeEmergency, allRescheduleRecords, filters]);

  // 8. Filtered Team Leader Wise Report
  const filteredTlGroups = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return tlEmployeeList
      .filter((tl) => {
        if (filters.employee !== 'ALL' && safeText(tl.name) !== filters.employee) return false;
        if (filters.department !== 'ALL' && safeText(tl.department) !== filters.department) {
          const hasDeptProj = safeProjects.some(
            (p) =>
              (p.projectManagerId === tl.id ||
                safeText(p.projectManagerName).toLowerCase() === safeText(tl.name).toLowerCase()) &&
              safeText(p.department) === filters.department
          );
          if (!hasDeptProj) return false;
        }
        return true;
      })
      .map((tl) => {
        const tlAllProjects = safeProjects.filter(
          (p) =>
            p.projectManagerId === tl.id ||
            safeText(p.projectManagerName).toLowerCase() === safeText(tl.name).toLowerCase()
        );
        const filteredTlProjects = tlAllProjects.filter((proj) => {
          if (filters.projectId !== 'ALL' && proj.id !== filters.projectId) return false;
          if (filters.department !== 'ALL' && safeText(proj.department) !== filters.department) return false;
          if (filters.projectStatus !== 'ALL' && proj.status !== filters.projectStatus) return false;
          if (!isSpanInRange(proj.startDate, proj.endDate, filters.fromDate, filters.toDate)) return false;

          const pTasks = safeTasks.filter((t) => {
            if (t.projectId !== proj.id) return false;
            if (filters.taskStatus !== 'ALL' && t.status !== filters.taskStatus) return false;
            if (filters.priority !== 'ALL' && t.priority !== filters.priority) return false;
            return true;
          });
          if ((filters.taskStatus !== 'ALL' || filters.priority !== 'ALL') && pTasks.length === 0) {
            return false;
          }

          const memberNames = Array.from(new Set(pTasks.map((t) => safeText(t.assigneeName)).filter(Boolean)));
          if (!q) return true;
          return (
            safeText(tl.name).toLowerCase().includes(q) ||
            safeText(proj.code).toLowerCase().includes(q) ||
            safeText(proj.name).toLowerCase().includes(q) ||
            safeText(proj.clientName).toLowerCase().includes(q) ||
            safeText(proj.domain).toLowerCase().includes(q) ||
            memberNames.some((n) => n.toLowerCase().includes(q))
          );
        });
        return { tl, tlAllProjects, filteredTlProjects };
      })
      .filter(
        ({ tlAllProjects, filteredTlProjects }) =>
          filteredTlProjects.length > 0 ||
          (!q &&
            filters.projectId === 'ALL' &&
            filters.projectStatus === 'ALL' &&
            filters.taskStatus === 'ALL' &&
            filters.priority === 'ALL' &&
            !filters.fromDate &&
            !filters.toDate &&
            tlAllProjects.length === 0)
      );
  }, [tlEmployeeList, safeProjects, safeTasks, filters]);

  // 9. Filtered Manager Level Report
  const filteredManagerGroups = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const scopedManagers = isManager
      ? managerEmployeeList.filter(
          (m) =>
            m.id === currentUser?.employeeId ||
            safeText(m.name).toLowerCase() === safeText(currentUser?.fullName).toLowerCase()
        )
      : managerEmployeeList;

    return scopedManagers
      .filter((mgr) => filters.manager === 'ALL' || safeText(mgr.name) === filters.manager)
      .map((mgr) => {
        const tlEmployeeIdSet = new Set(tlEmployeeList.map((t) => t.id));
        const tlsUnderMgr = safeEmployees.filter(
          (emp) =>
            tlEmployeeIdSet.has(emp.id) &&
            (emp.managerId === mgr.id ||
              safeText(emp.managerName).toLowerCase() === safeText(mgr.name).toLowerCase())
        );
        const tlIds = new Set(tlsUnderMgr.map((t) => t.id));
        const tlNames = new Set(tlsUnderMgr.map((t) => safeText(t.name).toLowerCase()));
        const mgrProjects = safeProjects.filter(
          (p) =>
            tlIds.has(p.projectManagerId) ||
            tlNames.has(safeText(p.projectManagerName).toLowerCase())
        );

        const filteredTls = tlsUnderMgr.filter((tl) => {
          if (filters.employee !== 'ALL' && safeText(tl.name) !== filters.employee) return false;
          if (filters.department !== 'ALL' && safeText(tl.department) !== filters.department) {
            const hasDeptProj = safeProjects.some(
              (p) =>
                (p.projectManagerId === tl.id ||
                  safeText(p.projectManagerName).toLowerCase() === safeText(tl.name).toLowerCase()) &&
                safeText(p.department) === filters.department
            );
            if (!hasDeptProj) return false;
          }

          const tlProjects = safeProjects.filter((p) => {
            const belongs =
              p.projectManagerId === tl.id ||
              safeText(p.projectManagerName).toLowerCase() === safeText(tl.name).toLowerCase();
            if (!belongs) return false;
            if (filters.projectId !== 'ALL' && p.id !== filters.projectId) return false;
            if (filters.department !== 'ALL' && safeText(p.department) !== filters.department) return false;
            if (filters.projectStatus !== 'ALL' && p.status !== filters.projectStatus) return false;
            if (!isSpanInRange(p.startDate, p.endDate, filters.fromDate, filters.toDate)) return false;
            return true;
          });

          const hasProjFilters = Boolean(
            filters.projectId !== 'ALL' ||
              filters.projectStatus !== 'ALL' ||
              filters.fromDate ||
              filters.toDate
          );
          if (hasProjFilters && tlProjects.length === 0) return false;
          if (!q) return true;

          const tlProjIds = new Set(tlProjects.map((p) => p.id));
          const tlTasks = safeTasks.filter((t) => tlProjIds.has(t.projectId));
          const members = Array.from(new Set(tlTasks.map((t) => safeText(t.assigneeName)).filter(Boolean)));
          return (
            safeText(mgr.name).toLowerCase().includes(q) ||
            safeText(tl.name).toLowerCase().includes(q) ||
            safeText(tl.department).toLowerCase().includes(q) ||
            tlProjects.some(
              (p) =>
                safeText(p.code).toLowerCase().includes(q) ||
                safeText(p.name).toLowerCase().includes(q) ||
                safeText(p.clientName).toLowerCase().includes(q)
            ) ||
            members.some((m) => m.toLowerCase().includes(q))
          );
        });

        return { mgr, tlsUnderMgr, mgrProjects, filteredTls };
      })
      .filter(
        ({ filteredTls }) =>
          filteredTls.length > 0 ||
          (!q &&
            filters.employee === 'ALL' &&
            filters.department === 'ALL' &&
            filters.projectId === 'ALL' &&
            filters.projectStatus === 'ALL' &&
            !filters.fromDate &&
            !filters.toDate)
      );
  }, [managerEmployeeList, tlEmployeeList, safeEmployees, safeProjects, safeTasks, isManager, currentUser, filters]);

  const getActiveExportPayload = () => {
    if (activeReport === 'tasks') {
      return {
        baseName: 'Task_Execution_Report',
        title: 'Task Execution Report',
        headers: ['Code', 'Title', 'Project', 'Department', 'Assignee', 'Priority', 'Expected', 'Work Done', 'Status'],
        rows: filteredTasksReport.map((t) => {
          const proj = safeProjects.find((p) => p.id === t.projectId);
          return [
            t.code,
            t.title,
            proj ? `${proj.code} - ${proj.name}` : t.projectId,
            resolveTaskDepartment(t) || '—',
            t.assigneeName,
            t.priority,
            t.expectedTime || '—',
            t.workDoneTime || '—',
            t.status
          ];
        })
      };
    }
    if (activeReport === 'rescheduled') {
      return {
        baseName: 'Reschedule_Report',
        title: 'Reschedule Report',
        headers: [
          'Task Code',
          'Task Name',
          'Assigned Employee',
          'Project',
          'Department',
          'Original Deadline',
          'Updated Deadline',
          'Additional Time (HH:MM)',
          'Manager Name',
          'Rescheduled On',
          'Current Status'
        ],
        rows: filteredRescheduleRecords.map((r) => [
          r.taskCode,
          r.taskTitle,
          r.employeeName,
          r.projectName,
          r.department || '—',
          r.previousDeadlineAt || r.originalDeadline,
          r.updatedDeadlineAt || r.rescheduledDeadline,
          r.additionalTime,
          r.managerName,
          r.rescheduledOn || '—',
          r.currentStatus
        ])
      };
    }
    if (activeReport === 'projects') {
      return {
        baseName: 'Project_Detailed_Report',
        title: 'Project Delivery & Progress Report',
        headers: ['Code', 'Name', 'Client', 'Department', 'Domain', 'Country', 'Team Leader', 'Timeline', 'Tasks', 'Status'],
        rows: filteredProjectsReport.map((p) => {
          const pTasks = safeTasks.filter((t) => t.projectId === p.id);
          return [
            p.code,
            p.name,
            p.clientName,
            p.department || '—',
            p.domain || '—',
            p.country || '—',
            p.projectManagerName || '—',
            `${p.startDate || '—'} -> ${p.endDate || '—'}`,
            pTasks.length,
            p.status
          ];
        })
      };
    }
    if (activeReport === 'completed_projects') {
      return {
        baseName: 'Completed_Projects_Report',
        title: 'Completed Projects Report',
        headers: ['Code', 'Project Name', 'Client', 'Department', 'Domain', 'Country', 'Team Leader', 'Start Date', 'End Date', 'Total Tasks', 'Status'],
        rows: filteredCompletedProjects.map((p) => {
          const pTasks = safeTasks.filter((t) => t.projectId === p.id);
          return [
            p.code,
            p.name,
            p.clientName,
            p.department || '—',
            p.domain || '—',
            p.country || '—',
            p.projectManagerName || '—',
            p.startDate || '—',
            p.endDate || '—',
            pTasks.length,
            p.status
          ];
        })
      };
    }
    if (activeReport === 'clients') {
      return {
        baseName: 'Client_Detailed_Report',
        title: 'Client Engagement & Portfolio Report',
        headers: ['ID', 'Name', 'SPOC', 'Phone', 'Email', 'GSTIN', 'City', 'Status'],
        rows: filteredClientsReport.map((c) => [c.id, c.name, c.contactPerson, c.phone, c.email, c.gstin, c.city, c.status])
      };
    }
    if (activeReport === 'emergency') {
      return {
        baseName: 'Emergency_Tasks_Detailed_Report',
        title: 'Emergency Client Tasks Audit Report',
        headers: ['Code', 'Title', 'Project', 'Team Leader', 'Employee', 'Location', 'Work Status', 'Approval'],
        rows: filteredEmergencyReport.map((e) => [
          e.code,
          e.title,
          e.projectName,
          e.managerName,
          e.employeeName,
          e.clientLocation,
          e.workStatus,
          e.approvalStatus
        ])
      };
    }
    if (activeReport === 'employees') {
      return {
        baseName: 'Employee_Productivity_Report',
        title: 'Employee Productivity Report',
        headers: [
          'Code',
          'Name',
          'Designation',
          'Department',
          'Total Tasks',
          'Closed',
          'Rescheduled Tasks',
          'Total Reschedules',
          'Additional Time (HH:MM)',
          'Productivity %',
          'SLA Status'
        ],
        rows: filteredEmployeeMetrics.map((m) => [
          m.emp.code || m.emp.id,
          m.emp.name,
          m.emp.designation,
          m.emp.department,
          m.eTasks.length,
          m.closed.length,
          m.rescheduledTaskCount,
          m.totalRescheduleCount,
          m.totalAddedRescheduleMins > 0 ? minutesToHHMM(m.totalAddedRescheduleMins).padStart(5, '0') : '00:00',
          `${m.completionPct}%`,
          m.slaStatus
        ])
      };
    }
    if (activeReport === 'managers' && (isAdmin || isManager)) {
      const rows = [];
      filteredTlGroups.forEach(({ tl, filteredTlProjects }) => {
        filteredTlProjects.forEach((p) => {
          const pTasks = safeTasks.filter(
            (t) =>
              t.projectId === p.id &&
              (filters.taskStatus === 'ALL' || t.status === filters.taskStatus) &&
              (filters.priority === 'ALL' || t.priority === filters.priority)
          );
          const members = Array.from(new Set(pTasks.map((t) => t.assigneeName).filter(Boolean))).join(' | ');
          rows.push([tl.code || tl.id, tl.name, p.department || tl.department, p.code, p.name, p.status, members || '—', pTasks.length]);
        });
      });
      return {
        baseName: 'Team_Leader_Wise_Report',
        title: 'Team Leader Wise Project & Team Report',
        headers: ['TL Code', 'Team Leader', 'Department', 'Project Code', 'Project Name', 'Project Status', 'Team Members', 'Total Tasks'],
        rows
      };
    }
    if (activeReport === 'manager_level' && canViewManagerReport) {
      const rows = [];
      filteredManagerGroups.forEach(({ mgr, filteredTls }) => {
        filteredTls.forEach((tl) => {
          const tlProjects = safeProjects.filter(
            (p) =>
              (p.projectManagerId === tl.id ||
                safeText(p.projectManagerName).toLowerCase() === safeText(tl.name).toLowerCase()) &&
              (filters.projectId === 'ALL' || p.id === filters.projectId) &&
              (filters.department === 'ALL' || safeText(p.department) === filters.department) &&
              (filters.projectStatus === 'ALL' || p.status === filters.projectStatus) &&
              isSpanInRange(p.startDate, p.endDate, filters.fromDate, filters.toDate)
          );
          if (tlProjects.length === 0) {
            rows.push([mgr.code || mgr.id, mgr.name, tl.code || tl.id, tl.name, '—', '—', '—', '—']);
          } else {
            tlProjects.forEach((p) => {
              const pTasks = safeTasks.filter((t) => t.projectId === p.id);
              const members = Array.from(new Set(pTasks.map((t) => t.assigneeName).filter(Boolean))).join(' | ');
              rows.push([mgr.code || mgr.id, mgr.name, tl.code || tl.id, tl.name, p.code, p.name, p.status, members || '—']);
            });
          }
        });
      });
      return {
        baseName: 'Manager_Level_Report',
        title: 'Manager Level Report',
        headers: ['Manager ID', 'Manager Name', 'TL ID', 'Team Leader', 'Project Code', 'Project Name', 'Project Status', 'Team Members Working'],
        rows
      };
    }
    if (activeReport === 'password_changes' && isAdmin) {
      return {
        baseName: 'Password_Change_History_Report',
        title: 'Password Change History Report',
        headers: [
          'Employee Name',
          'User ID',
          'Department',
          'Date of Password Change',
          'Time of Password Change',
          'Last Changed Date & Time',
          'Current Password',
          'Status'
        ],
        rows: filteredPasswordChangeLogs.map((rec) => [
          safeText(rec.employeeName, '—'),
          safeText(rec.userId, '—'),
          safeText(rec.department, '—'),
          safeText(rec.date, '—'),
          safeText(rec.time, '—'),
          safeText(rec.lastChangedDisplay, '—'),
          rec.currentPasswordStatus === 'Active' ? '••••••••' : '—',
          safeText(rec.currentPasswordStatus, 'Inactive')
        ])
      };
    }
    return null;
  };

  const userPerms = currentUser?.permissions || buildRolePermissions(currentUser?.role || 'Employee');
  const canViewSubReport = (permKey, defaultAllowed = true) => {
    if (userPerms && userPerms[permKey] && typeof userPerms[permKey].view === 'boolean') {
      return userPerms[permKey].view;
    }
    return defaultAllowed;
  };

  const reportCards = useMemo(() => {
    const cards = [];
    if (canViewSubReport('report_tasks', true)) {
      cards.push({
        key: 'tasks',
        title: 'Task Execution Report',
        desc: 'Expected vs Work Done SLA variance, timestamps, checklist progress & status',
        count: `${safeTasks.length} Tasks`
      });
    }
    if (canViewSubReport('report_rescheduled', true)) {
      cards.push({
        key: 'rescheduled',
        title: 'Reschedule Report',
        desc: 'Rescheduled tasks, original vs updated deadlines, additional HH:MM & manager audit',
        count: `${allRescheduleRecords.length} Rescheduled`,
        highlight: true
      });
    }
    if (canViewSubReport('report_projects', true)) {
      cards.push({
        key: 'projects',
        title: 'Project Report',
        desc: 'Client, domain, country, TL ownership, hours logged & completion progress',
        count: `${safeProjects.length} Projects`
      });
    }
    if (canViewSubReport('report_completed_projects', true)) {
      const completedCount = safeProjects.filter((p) => p.status === 'Completed').length;
      cards.push({
        key: 'completed_projects',
        title: 'Completed Projects Report',
        desc: 'Delivered & closed projects with client, timeline, Team Leader, tasks & SLA summary',
        count: `${completedCount} Completed`
      });
    }
    if (canViewSubReport('report_clients', true)) {
      cards.push({
        key: 'clients',
        title: 'Client Report',
        desc: 'SPOC contact, GSTIN, city, linked projects, task pipeline & SLA hours',
        count: `${safeClients.length} Clients`
      });
    }
    if (canViewSubReport('report_emergency', true)) {
      cards.push({
        key: 'emergency',
        title: 'Emergency Tasks Report',
        desc: 'Client site emergency logs, time duration, work status & TL approval audit',
        count: `${safeEmergency.length} Logs`
      });
    }
    if (canViewSubReport('report_employees', true)) {
      cards.push({
        key: 'employees',
        title: 'Employee Productivity Report',
        desc: 'Role breakdown, stage counts, SLA hours, productivity score & top contributor',
        count: `${safeEmployees.length} Staff`
      });
    }

    if (canViewSubReport('report_managers', isAdmin || isManager)) {
      cards.push({
        key: 'managers',
        title: 'Team Leader Wise Report',
        desc: 'Each Team Leader, assigned projects, project status & team members',
        count: `${tlEmployeeList.length} TLs`
      });
    }

    if (canViewSubReport('report_manager_level', canViewManagerReport)) {
      const scopedMgrs = isManager
        ? managerEmployeeList.filter(
            (m) =>
              m.id === currentUser?.employeeId ||
              safeText(m.name).toLowerCase() === safeText(currentUser?.fullName).toLowerCase()
          )
        : managerEmployeeList;
      cards.push({
        key: 'manager_level',
        title: 'Manager Wise Report',
        desc: 'Manager level: Team Leaders under Manager, their projects & team members working under each TL',
        count: `${scopedMgrs.length} Manager${scopedMgrs.length === 1 ? '' : 's'}`
      });
    }

    if (isAdmin) {
      cards.push({
        key: 'password_changes',
        title: 'Password Change History Report',
        desc: 'Admin-only audit history of password changes & OTP resets with employee, department, date & time',
        count: `${safePasswordChangeLogs.length} Event${safePasswordChangeLogs.length === 1 ? '' : 's'}`,
        highlight: true
      });
    }
    return cards;
  }, [
    isAdmin,
    isManager,
    canViewManagerReport,
    currentUser,
    safeTasks.length,
    safeProjects,
    safeClients.length,
    safeEmergency.length,
    safeEmployees.length,
    tlEmployeeList.length,
    managerEmployeeList,
    allRescheduleRecords.length,
    safePasswordChangeLogs.length
  ]);

  const speakMessage = (msgId, speechText) => {
    if (!isSpeechSynthesisSupported()) {
      setVoiceNotice('Voice playback is not supported in this browser.');
      return;
    }
    if (speakingMsgId === msgId) {
      stopVoiceReply();
      setSpeakingMsgId(null);
      return;
    }
    speakVoiceReply(speechText, {
      onStart: () => setSpeakingMsgId(msgId),
      onEnd: () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev)),
      onError: () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev))
    });
  };

  const askReportAi = (questionText, { forceSpeak = false } = {}) => {
    const clean = safeText(questionText).trim();
    if (!clean || aiThinking) return;
    setVoiceNotice('');
    setAiOpen(true);

    const userMsgId = `rep-u-${Date.now()}`;
    setAiMessages((prev) => [
      ...prev,
      { id: userMsgId, sender: 'user', text: clean, time: formatClockNow() }
    ]);
    setAiInput('');
    setAiThinking(true);

    window.setTimeout(() => {
      const reply = analyzeReportsAndAnswer(clean, {
        activeReport,
        currentUser,
        projects: safeProjects,
        clients: safeClients,
        employees: safeEmployees,
        users: safeUsers,
        tasks: safeTasks,
        emergencyTasks: safeEmergency,
        reschedules: allRescheduleRecords,
        passwordChanges: isAdmin ? safePasswordChangeLogs : [],
        filteredTasks: activeReport === 'tasks' ? filteredTasksReport : undefined,
        filteredProjects: activeReport === 'projects' ? filteredProjectsReport : undefined,
        filteredClients: activeReport === 'clients' ? filteredClientsReport : undefined,
        filteredEmergency: activeReport === 'emergency' ? filteredEmergencyReport : undefined,
        filteredReschedules: activeReport === 'rescheduled' ? filteredRescheduleRecords : undefined
      });
      const botMsgId = `rep-b-${Date.now() + 1}`;
      setAiMessages((prev) => [
        ...prev,
        {
          id: botMsgId,
          sender: 'bot',
          text: reply.text,
          speechText: reply.speechText,
          time: formatClockNow()
        }
      ]);
      setAiThinking(false);
      if (forceSpeak || voiceAutoSpeak) {
        speakMessage(botMsgId, reply.speechText);
      }
    }, 200);
  };

  const toggleReportVoiceMic = () => {
    setVoiceNotice('');
    if (isListening) {
      try {
        speechRecRef.current?.stop?.();
      } catch {}
      setIsListening(false);
      setInterimTranscript('');
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setVoiceNotice('Voice microphone input is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    stopVoiceReply();
    setSpeakingMsgId(null);
    setInterimTranscript('');
    setIsListening(true);
    speechRecRef.current = startVoiceCapture({
      onInterim: (interim) => setInterimTranscript(interim),
      onResult: (transcript) => {
        setIsListening(false);
        setInterimTranscript('');
        askReportAi(transcript, { forceSpeak: true });
      },
      onError: (errMsg) => {
        setIsListening(false);
        setInterimTranscript('');
        setVoiceNotice(errMsg);
      },
      onEnd: () => {
        setIsListening(false);
      }
    });
  };

  const reportContextLabel =
    {
      hub: 'All Reports & Analytics Hub',
      tasks: 'Task Execution Report',
      rescheduled: 'Reschedule Report',
      projects: 'Project Delivery & Progress Report',
      completed_projects: 'Completed Projects Report',
      clients: 'Client Portfolio Report',
      emergency: 'Emergency Client Tasks Audit Report',
      employees: 'Employee Productivity Report',
      managers: 'Team Leader Wise Project & Team Report',
      manager_level: 'Manager Level Report',
      password_changes: 'Password Change History Report'
    }[activeReport] || 'Reports';

  const reportAiQuickPrompts =
    activeReport === 'emergency'
      ? [
          'Analyze current report',
          'Which employees have the most emergency tasks?',
          'Pending TL Approvals count?',
          'Emergency logs for Barath S?'
        ]
      : activeReport === 'managers' || activeReport === 'manager_level'
      ? [
          'Analyze current report',
          'Who is Manager and who are Team Leaders?',
          'Projects under Balamurugan S?',
          'Projects under Yogesh?'
        ]
      : [
          'Analyze current report',
          'Pending Emergency approvals?',
          'Manager & Team Leader breakdown?',
          'Projects by Country and Client?'
        ];

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {activeReport !== 'hub' && (
            <button
              type="button"
              onClick={() => switchReport('hub')}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
            >
              <Icon name="arrowLeft" className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900 truncate">
              {activeReport === 'hub' && 'Reports & Analytics Hub'}
              {activeReport === 'tasks' && 'Task Execution Report'}
              {activeReport === 'rescheduled' && 'Reschedule Report'}
              {activeReport === 'projects' && 'Project Delivery & Progress Report'}
              {activeReport === 'completed_projects' && 'Completed Projects Report'}
              {activeReport === 'clients' && 'Client Engagement & Portfolio Report'}
              {activeReport === 'emergency' && 'Emergency Client Tasks Audit Report'}
              {activeReport === 'employees' && 'Employee Productivity Report'}
              {activeReport === 'managers' && 'Team Leader Wise Project & Team Report'}
              {activeReport === 'manager_level' && 'Manager Level Report (Team Leaders, Projects & Team Members)'}
              {activeReport === 'password_changes' && 'Password Change History Report'}
            </h2>
            <p className="text-xs text-slate-500">
              {activeReport === 'hub'
                ? 'Select any report module to filter live records and export to Excel or PDF.'
                : 'Apply multiple filters below and export the filtered results to Excel or PDF.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const nextOpen = !aiOpen;
              setAiOpen(nextOpen);
              if (!nextOpen) {
                stopVoiceReply();
                setSpeakingMsgId(null);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold cursor-pointer transition ${
              aiOpen
                ? 'border-indigo-300 bg-indigo-600 text-white shadow-xs'
                : 'border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700'
            }`}
          >
            <Icon name="sparkles" className="w-3.5 h-3.5" />
            <span>AI &amp; Voice Insights</span>
          </button>
          {activeReport !== 'hub' && (
            <>
              <button
                type="button"
                onClick={() => {
                  const payload = getActiveExportPayload();
                  if (payload) {
                    exportReportExcel(
                      `${payload.baseName}.xls`,
                      payload.title,
                      activeFilterSummary,
                      payload.headers,
                      payload.rows
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shadow-xs"
              >
                <Icon name="download" className="w-3.5 h-3.5" />
                Export Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  const payload = getActiveExportPayload();
                  if (payload) {
                    exportReportPdf(
                      `${payload.baseName}.pdf`,
                      payload.title,
                      activeFilterSummary,
                      payload.headers,
                      payload.rows
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shadow-xs"
              >
                <Icon name="download" className="w-3.5 h-3.5" />
                Export PDF
              </button>
            </>
          )}
        </div>
      </div>

      {aiOpen && (
        <div className="bg-white rounded-2xl border border-indigo-200/90 shadow-sm overflow-hidden">
          <div className="px-4 py-3 bg-gradient-to-r from-indigo-50 via-sky-50 to-teal-50 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <Icon name="sparkles" className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs sm:text-[13px] font-extrabold text-slate-900">
                  AI Report Analyst &amp; Voice Assistant
                </div>
                <div className="text-[11px] text-slate-600">
                  Analyzing: <span className="font-bold text-indigo-700">{reportContextLabel}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => askReportAi('Analyze current report')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
              >
                <Icon name="sparkles" className="w-3.5 h-3.5" />
                Analyze Current Report
              </button>
              <button
                type="button"
                aria-pressed={voiceAutoSpeak}
                onClick={() => {
                  const next = !voiceAutoSpeak;
                  setVoiceAutoSpeak(next);
                  if (!next) {
                    stopVoiceReply();
                    setSpeakingMsgId(null);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer ${
                  voiceAutoSpeak
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                <Icon name={voiceAutoSpeak ? 'volume' : 'volumeOff'} className="w-3.5 h-3.5" />
                <span>Voice Reply: {voiceAutoSpeak ? 'On' : 'Off'}</span>
              </button>
              {speakingMsgId && (
                <button
                  type="button"
                  onClick={() => {
                    stopVoiceReply();
                    setSpeakingMsgId(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                >
                  Stop Voice
                </button>
              )}
            </div>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {reportAiQuickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => askReportAi(prompt)}
                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 text-[11px] font-bold cursor-pointer transition"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl bg-slate-50/80 border border-slate-200/80 p-3">
              {aiMessages.map((msg) => {
                const isUser = msg.sender === 'user';
                const isSpeaking = speakingMsgId === msg.id;
                return (
                  <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2 text-xs whitespace-pre-line leading-relaxed ${
                        isUser
                          ? 'bg-indigo-600 text-white rounded-br-sm font-medium'
                          : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm shadow-2xs'
                      }`}
                    >
                      <div>{safeText(msg.text)}</div>
                      {!isUser && (
                        <div className="mt-1.5 pt-1.5 border-t border-slate-100 flex items-center justify-between gap-3">
                          <span className="text-[10px] text-slate-400">{safeText(msg.time)}</span>
                          <button
                            type="button"
                            onClick={() => speakMessage(msg.id, msg.speechText || msg.text)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                              isSpeaking
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700'
                            }`}
                          >
                            <Icon name={isSpeaking ? 'volumeOff' : 'volume'} className="w-3 h-3" />
                            <span>{isSpeaking ? 'Stop Audio' : 'Listen'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {aiThinking && (
                <div className="text-xs text-slate-500 font-medium px-2">Analyzing report data...</div>
              )}
            </div>

            {voiceNotice && (
              <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                {voiceNotice}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                askReportAi(aiInput);
              }}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2"
            >
              <input
                type="text"
                aria-label="Ask AI about reports"
                value={isListening && interimTranscript ? interimTranscript : aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder={
                  isListening
                    ? 'Listening... speak your question about the reports'
                    : 'Ask a question about these reports (or click Speak to use voice)...'
                }
                className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                aria-label={isListening ? 'Stop voice input' : 'Ask by voice'}
                onClick={toggleReportVoiceMic}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition shrink-0 ${
                  isListening
                    ? 'border-rose-300 bg-rose-600 text-white animate-pulse'
                    : 'border-slate-200 bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700'
                }`}
              >
                <Icon name="mic" className="w-3.5 h-3.5" />
                <span>{isListening ? 'Listening...' : 'Speak'}</span>
              </button>
              <button
                type="submit"
                disabled={aiThinking || !aiInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Icon name="send" className="w-3.5 h-3.5" />
                <span>Ask AI</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {activeReport === 'hub' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {reportCards.map((rc) => (
            <button
              key={rc.key}
              type="button"
              onClick={() => switchReport(rc.key)}
              className={`rounded-2xl p-4 sm:p-5 border shadow-xs hover:border-indigo-500 hover:shadow-md transition text-left flex flex-col justify-between gap-3.5 cursor-pointer ${
                rc.highlight
                  ? 'bg-sky-50/70 border-sky-200'
                  : 'bg-white border-slate-200/80'
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <div
                  style={{ backgroundColor: 'var(--tf-primary-soft)', color: 'var(--tf-primary)' }}
                  className="p-2 rounded-xl"
                >
                  <Icon name="chart" className="w-4 h-4" />
                </div>
                <span
                  style={rc.highlight ? undefined : { color: 'var(--tf-primary)' }}
                  className={`text-[11.5px] font-black ${
                    rc.highlight
                      ? 'px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200'
                      : ''
                  }`}
                >
                  {safeText(rc.count)}
                </span>
              </div>
              <div>
                <h3 className="text-[13px] font-extrabold text-slate-900">{safeText(rc.title)}</h3>
                <p className="text-[11.5px] text-slate-500 mt-1">{safeText(rc.desc)}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {activeReport === 'managers' && canViewSubReport('report_managers', isAdmin || isManager) && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Showing ${filteredTlGroups.length} TL${filteredTlGroups.length === 1 ? '' : 's'}`}
            searchPlaceholder="Search TL, project, client, member..."
            showDateRange
            showEmployee
            employeeLabel="Team Leader"
            employeeOptions={tlNameOptions}
            showProject
            projectOptions={safeProjects}
            showDepartment
            departmentOptions={departmentOptions}
            showStatus
            statusField="projectStatus"
            statusLabel="Project Status"
            statusOptions={['Active', 'Completed', 'Inactive']}
            showPriority
          />

          {filteredTlGroups.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 border border-slate-200/80 text-center text-xs text-slate-400">
              No Team Leader records match the selected filters.
            </div>
          ) : (
            filteredTlGroups.map(({ tl, tlAllProjects, filteredTlProjects }) => {
              const projIds = new Set(filteredTlProjects.map((p) => p.id));
              const tlAllTasks = safeTasks.filter(
                (t) =>
                  projIds.has(t.projectId) &&
                  (filters.taskStatus === 'ALL' || t.status === filters.taskStatus) &&
                  (filters.priority === 'ALL' || t.priority === filters.priority)
              );
              const tlMemberNames = Array.from(
                new Set([
                  ...tlAllTasks.map((t) => safeText(t.assigneeName)).filter(Boolean),
                  ...safeEmployees
                    .filter(
                      (emp) =>
                        emp.id !== tl.id &&
                        safeText(emp.department) === safeText(tl.department) &&
                        !safeText(emp.designation).toLowerCase().includes('team leader')
                    )
                    .map((emp) => safeText(emp.name))
                ])
              );
              const closedCnt = tlAllTasks.filter((t) => t.status === 'Close').length;
              const deliveryPct =
                tlAllTasks.length > 0 ? Math.round((closedCnt / tlAllTasks.length) * 100) : 0;

              return (
                <div
                  key={tl.id}
                  className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
                >
                  <div className="px-4 py-3.5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-indigo-500/30 border border-indigo-300/30 text-indigo-100 font-black text-xs flex items-center justify-center shrink-0">
                        {getInitials(tl.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-white/10 text-indigo-200 font-mono text-[10px] font-bold">
                            {safeText(tl.code || tl.id)}
                          </span>
                          <span className="text-sm sm:text-[15px] font-black tracking-tight truncate">
                            {safeText(tl.name)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-extrabold">
                            Team Leader
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-300 mt-0.5 truncate">
                          {safeText(tl.department)} • {safeText(tl.email, '—')} • {safeText(tl.phone, '—')}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setDrillPopup({
                            title: `${safeText(tl.name)} — Managed Projects (${filteredTlProjects.length})`,
                            items: filteredTlProjects.map((pr) => ({
                              ...pr,
                              title: safeText(pr.name),
                              assigneeName: `${safeText(pr.clientName)} • ${safeText(pr.domain, '—')}`
                            }))
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-center cursor-pointer transition"
                      >
                        <div className="text-[9.5px] font-bold text-slate-300">Managed Projects</div>
                        <div className="text-[13px] font-black text-white mt-0.5">
                          {filteredTlProjects.length}
                          {filteredTlProjects.length !== tlAllProjects.length && (
                            <span className="text-[10px] text-slate-300 ml-1">/ {tlAllProjects.length}</span>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDrillPopup({
                            title: `${safeText(tl.name)} — Team Members (${tlMemberNames.length})`,
                            items: tlMemberNames.map((mName, idx) => {
                              const mTasks = tlAllTasks.filter((t) => safeText(t.assigneeName) === mName);
                              const empObj = safeEmployees.find((e) => safeText(e.name) === mName);
                              return {
                                id: empObj?.id || `${tl.id}-EMP-${idx + 1}`,
                                code: empObj?.code || empObj?.id || `EMP-${idx + 1}`,
                                title: mName,
                                assigneeName: `${safeText(empObj?.designation, 'Employee')} (${mTasks.length} tasks)`,
                                status: empObj?.status || 'Active'
                              };
                            })
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-center cursor-pointer transition"
                      >
                        <div className="text-[9.5px] font-bold text-slate-300">Team Members</div>
                        <div className="text-[13px] font-black text-white mt-0.5">{tlMemberNames.length}</div>
                      </button>

                      <div className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/10 text-center">
                        <div className="text-[9.5px] font-bold text-slate-300">Delivery Rate</div>
                        <div className="text-[13px] font-black text-emerald-300 mt-0.5">
                          {deliveryPct}% ({closedCnt}/{tlAllTasks.length})
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11.5px]">
                      <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                        <tr>
                          <th className="px-3.5 py-3">Project &amp; Timeline</th>
                          <th className="px-3.5 py-3">Client &amp; Domain</th>
                          <th className="px-3 py-3">Project Status</th>
                          <th className="px-3.5 py-3">Team Members Working On Project</th>
                          <th className="px-2.5 py-3 text-center">Total Tasks</th>
                          <th className="px-2.5 py-3 text-center">Active</th>
                          <th className="px-2.5 py-3 text-center">Closed</th>
                          <th className="px-3.5 py-3">SLA Hours (Exp / Done)</th>
                          <th className="px-3.5 py-3">Progress</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredTlProjects.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="px-5 py-6 text-center text-slate-400">
                              No matching projects under {safeText(tl.name)}.
                            </td>
                          </tr>
                        ) : (
                          filteredTlProjects.map((proj) => {
                            const pTasks = safeTasks.filter(
                              (t) =>
                                t.projectId === proj.id &&
                                (filters.taskStatus === 'ALL' || t.status === filters.taskStatus) &&
                                (filters.priority === 'ALL' || t.priority === filters.priority)
                            );
                            const activeTasks = pTasks.filter((t) => t.status !== 'Close');
                            const closedTasks = pTasks.filter((t) => t.status === 'Close');
                            const expM = pTasks.reduce((s, t) => s + durationToMinutes(t.expectedTime), 0);
                            const doneM = pTasks.reduce((s, t) => s + durationToMinutes(t.workDoneTime), 0);
                            const isOvertime = expM > 0 && doneM > expM;
                            const progPct =
                              pTasks.length > 0 ? Math.round((closedTasks.length / pTasks.length) * 100) : 0;

                            const memberNames = Array.from(
                              new Set(pTasks.map((t) => safeText(t.assigneeName)).filter(Boolean))
                            );
                            const teamMembersDetail = memberNames.map((mName) => {
                              const mTasks = pTasks.filter((t) => safeText(t.assigneeName) === mName);
                              const mEmg = safeEmergency.filter(
                                (em) => em.projectId === proj.id && safeText(em.employeeName) === mName
                              );
                              return { name: mName, tasks: mTasks, emergencyCount: mEmg.length };
                            });

                            return (
                              <tr key={proj.id} className="hover:bg-slate-50/70 align-top">
                                <td className="px-4 py-3 min-w-[180px]">
                                  <div className="font-bold text-slate-900">
                                    <span className="font-mono text-indigo-600 mr-1.5">{safeText(proj.code)}</span>
                                    {safeText(proj.name)}
                                  </div>
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    {safeText(proj.startDate, '—')} → {safeText(proj.endDate, '—')}
                                  </div>
                                </td>

                                <td className="px-4 py-3 min-w-[165px]">
                                  <div className="font-bold text-slate-800">{safeText(proj.clientName, '—')}</div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    {safeText(proj.domain, '—')} • {safeText(proj.country, '—')}
                                  </div>
                                </td>

                                <td className="px-3 py-3">
                                  <StatusBadge status={proj.status} />
                                </td>

                                <td className="px-4 py-3 min-w-[200px]">
                                  {teamMembersDetail.length === 0 ? (
                                    <span className="text-[11px] text-slate-400">No members assigned</span>
                                  ) : (
                                    <div className="flex flex-col gap-1.5">
                                      {teamMembersDetail.map((mem) => (
                                        <button
                                          key={mem.name}
                                          type="button"
                                          onClick={() =>
                                            setDrillPopup({
                                              title: `${safeText(proj.code)} • ${mem.name} — Assigned Tasks`,
                                              items: mem.tasks
                                            })
                                          }
                                          className="inline-flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200/80 text-left transition cursor-pointer w-fit"
                                        >
                                          <span className="inline-flex items-center gap-2">
                                            <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                                              {getInitials(mem.name)}
                                            </span>
                                            <span className="font-bold text-slate-800">{mem.name}</span>
                                          </span>
                                          <span className="px-1.5 py-0.5 rounded-md bg-white text-indigo-700 border border-indigo-100 text-[10px] font-mono font-extrabold">
                                            {mem.tasks.length}t{mem.emergencyCount > 0 ? ` +${mem.emergencyCount}e` : ''}
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </td>

                                <td className="px-3 py-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDrillPopup({
                                        title: `${safeText(proj.code)} • ${safeText(proj.name)} — Total Tasks`,
                                        items: pTasks
                                      })
                                    }
                                    className="w-7 h-7 rounded-lg bg-slate-900 hover:bg-indigo-600 text-white font-extrabold inline-flex items-center justify-center cursor-pointer"
                                  >
                                    {pTasks.length}
                                  </button>
                                </td>

                                <td className="px-3 py-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDrillPopup({
                                        title: `${safeText(proj.code)} • ${safeText(proj.name)} — Active Tasks`,
                                        items: activeTasks
                                      })
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-600 text-amber-700 hover:text-white font-extrabold cursor-pointer"
                                  >
                                    {activeTasks.length}
                                  </button>
                                </td>

                                <td className="px-3 py-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDrillPopup({
                                        title: `${safeText(proj.code)} • ${safeText(proj.name)} — Closed Tasks`,
                                        items: closedTasks
                                      })
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white font-extrabold cursor-pointer"
                                  >
                                    {closedTasks.length}
                                  </button>
                                </td>

                                <td className="px-4 py-3 text-[11px] whitespace-nowrap">
                                  <div className="font-semibold text-slate-600">
                                    Exp: <span className="font-bold text-slate-900">{expM > 0 ? minutesToHHMM(expM) : '—'}</span>
                                  </div>
                                  <div className="font-semibold">
                                    Done:{' '}
                                    <span
                                      className={`font-extrabold ${
                                        doneM === 0
                                          ? 'text-slate-400'
                                          : isOvertime
                                          ? 'text-rose-600'
                                          : 'text-emerald-600'
                                      }`}
                                    >
                                      {doneM > 0 ? minutesToHHMM(doneM) : '—'}
                                    </span>
                                  </div>
                                </td>

                                <td className="px-4 py-3 min-w-[110px]">
                                  <div className="text-[11px] font-extrabold text-slate-800 mb-1">{progPct}%</div>
                                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                      style={{ width: `${progPct}%` }}
                                      className="h-full rounded-full bg-emerald-500"
                                    />
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeReport === 'manager_level' && canViewSubReport('report_manager_level', canViewManagerReport) && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Showing ${filteredManagerGroups.length} Manager${filteredManagerGroups.length === 1 ? '' : 's'}`}
            searchPlaceholder="Search Manager, Team Leader, Project, Member..."
            showDateRange
            showManager
            managerOptions={Array.from(new Set(managerEmployeeList.map((m) => safeText(m.name)).filter(Boolean))).sort()}
            showEmployee
            employeeLabel="Team Leader"
            employeeOptions={tlNameOptions}
            showProject
            projectOptions={safeProjects}
            showDepartment
            departmentOptions={departmentOptions}
            showStatus
            statusField="projectStatus"
            statusLabel="Project Status"
            statusOptions={['Active', 'Completed', 'Inactive']}
          />

          {filteredManagerGroups.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 border border-slate-200/80 text-center text-xs text-slate-400">
              No Manager Level records match the selected filters.
            </div>
          ) : (
            filteredManagerGroups.map(({ mgr, tlsUnderMgr, mgrProjects, filteredTls }) => {
              const mgrProjIds = new Set(mgrProjects.map((p) => p.id));
              const mgrTasks = safeTasks.filter((t) => mgrProjIds.has(t.projectId));
              const tlIds = new Set(tlsUnderMgr.map((t) => t.id));
              const totalMembersUnderMgr = Array.from(
                new Set([
                  ...mgrTasks.map((t) => safeText(t.assigneeName)).filter(Boolean),
                  ...safeEmployees
                    .filter(
                      (emp) =>
                        !tlIds.has(emp.id) &&
                        emp.id !== mgr.id &&
                        !safeText(emp.designation).toLowerCase().includes('manager') &&
                        tlsUnderMgr.some((tl) => safeText(tl.department) === safeText(emp.department))
                    )
                    .map((emp) => safeText(emp.name))
                ])
              );

              return (
                <div
                  key={mgr.id}
                  className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
                >
                  <div className="px-4 py-3.5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/25 border border-amber-300/40 text-amber-200 font-black text-xs flex items-center justify-center shrink-0">
                        {getInitials(mgr.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-white/10 text-amber-200 font-mono text-[10px] font-bold">
                            {safeText(mgr.code || mgr.id)}
                          </span>
                          <span className="text-sm sm:text-[15px] font-black tracking-tight truncate">
                            {safeText(mgr.name)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30 text-[10px] font-extrabold">
                            {safeText(mgr.designation, 'Manager')}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-300 mt-0.5 truncate">
                          {safeText(mgr.department)} • {safeText(mgr.email, '—')} • {safeText(mgr.phone, '—')}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setDrillPopup({
                            title: `${safeText(mgr.name)} — Team Leaders (${filteredTls.length})`,
                            items: filteredTls.map((tl) => ({
                              id: tl.id,
                              code: tl.code || tl.id,
                              title: safeText(tl.name),
                              assigneeName: safeText(tl.department),
                              status: tl.status || 'Active'
                            }))
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-center cursor-pointer transition"
                      >
                        <div className="text-[9.5px] font-bold text-slate-300">Team Leaders</div>
                        <div className="text-[13px] font-black text-amber-300 mt-0.5">{filteredTls.length}</div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDrillPopup({
                            title: `${safeText(mgr.name)} — Total Projects (${mgrProjects.length})`,
                            items: mgrProjects.map((pr) => ({
                              ...pr,
                              title: safeText(pr.name),
                              assigneeName: `TL: ${safeText(pr.projectManagerName)}`
                            }))
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-center cursor-pointer transition"
                      >
                        <div className="text-[9.5px] font-bold text-slate-300">Total Projects</div>
                        <div className="text-[13px] font-black text-white mt-0.5">{mgrProjects.length}</div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDrillPopup({
                            title: `${safeText(mgr.name)} — Team Members Working (${totalMembersUnderMgr.length})`,
                            items: totalMembersUnderMgr.map((mName, idx) => {
                              const empObj = safeEmployees.find((e) => safeText(e.name) === mName);
                              const mTasks = mgrTasks.filter((t) => safeText(t.assigneeName) === mName);
                              return {
                                id: empObj?.id || `${mgr.id}-MEM-${idx + 1}`,
                                code: empObj?.code || empObj?.id || `EMP-${idx + 1}`,
                                title: mName,
                                assigneeName: `${safeText(empObj?.designation, 'Employee')} (${mTasks.length} tasks)`,
                                status: empObj?.status || 'Active'
                              };
                            })
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-center cursor-pointer transition"
                      >
                        <div className="text-[9.5px] font-bold text-slate-300">Team Members</div>
                        <div className="text-[13px] font-black text-emerald-300 mt-0.5">{totalMembersUnderMgr.length}</div>
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11.5px]">
                      <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                        <tr>
                          <th className="px-3.5 py-3">Team Leader</th>
                          <th className="px-2.5 py-3 text-center">Projects Count</th>
                          <th className="px-3.5 py-3">Projects Under Team Leader</th>
                          <th className="px-3.5 py-3">Members Working Under TL</th>
                          <th className="px-2.5 py-3 text-center">Total Tasks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredTls.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-5 py-6 text-center text-slate-400">
                              No Team Leaders found under {safeText(mgr.name)}.
                            </td>
                          </tr>
                        ) : (
                          filteredTls.map((tl) => {
                            const tlProjects = safeProjects.filter(
                              (p) =>
                                (p.projectManagerId === tl.id ||
                                  safeText(p.projectManagerName).toLowerCase() === safeText(tl.name).toLowerCase()) &&
                                (filters.projectId === 'ALL' || p.id === filters.projectId) &&
                                (filters.department === 'ALL' || safeText(p.department) === filters.department) &&
                                (filters.projectStatus === 'ALL' || p.status === filters.projectStatus) &&
                                isSpanInRange(p.startDate, p.endDate, filters.fromDate, filters.toDate)
                            );
                            const tlProjIds = new Set(tlProjects.map((p) => p.id));
                            const tlTasks = safeTasks.filter((t) => tlProjIds.has(t.projectId));
                            const memberNames = Array.from(
                              new Set([
                                ...tlTasks.map((t) => safeText(t.assigneeName)).filter(Boolean),
                                ...safeEmployees
                                  .filter(
                                    (emp) =>
                                      emp.id !== tl.id &&
                                      emp.id !== mgr.id &&
                                      !safeText(emp.designation).toLowerCase().includes('team leader') &&
                                      !safeText(emp.designation).toLowerCase().includes('manager') &&
                                      safeText(emp.department) === safeText(tl.department)
                                  )
                                  .map((emp) => safeText(emp.name))
                              ])
                            );

                            return (
                              <tr key={tl.id} className="hover:bg-slate-50/70 align-top">
                                <td className="px-4 py-3 min-w-[180px]">
                                  <div className="flex items-center gap-2.5">
                                    <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                                      {getInitials(tl.name)}
                                    </span>
                                    <div>
                                      <div className="font-bold text-slate-900">{safeText(tl.name)}</div>
                                      <div className="text-[11px] text-slate-500">
                                        {safeText(tl.code || tl.id)} • {safeText(tl.department)}
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                <td className="px-3 py-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDrillPopup({
                                        title: `${safeText(tl.name)} — Projects (${tlProjects.length})`,
                                        items: tlProjects.map((pr) => ({
                                          ...pr,
                                          title: safeText(pr.name),
                                          assigneeName: safeText(pr.clientName)
                                        }))
                                      })
                                    }
                                    className="w-7 h-7 rounded-lg bg-slate-900 hover:bg-indigo-600 text-white font-extrabold inline-flex items-center justify-center cursor-pointer"
                                  >
                                    {tlProjects.length}
                                  </button>
                                </td>

                                <td className="px-4 py-3 min-w-[230px]">
                                  {tlProjects.length === 0 ? (
                                    <span className="text-[11px] text-slate-400">No projects assigned</span>
                                  ) : (
                                    <div className="divide-y divide-slate-100">
                                      {tlProjects.map((proj) => (
                                        <div
                                          key={proj.id}
                                          className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0"
                                        >
                                          <div className="min-w-0">
                                            <div className="font-bold text-slate-900 truncate">
                                              <span className="font-mono text-indigo-600 mr-1.5">{safeText(proj.code)}</span>
                                              {safeText(proj.name)}
                                            </div>
                                            <div className="text-[10px] text-slate-500 truncate">
                                              {safeText(proj.clientName)}
                                            </div>
                                          </div>
                                          <StatusBadge status={proj.status} />
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>

                                <td className="px-4 py-3 min-w-[210px]">
                                  {memberNames.length === 0 ? (
                                    <span className="text-[11px] text-slate-400">No members assigned</span>
                                  ) : (
                                    <div className="flex flex-wrap gap-1.5">
                                      {memberNames.map((mName) => {
                                        const mTasks = tlTasks.filter((t) => safeText(t.assigneeName) === mName);
                                        return (
                                          <button
                                            key={mName}
                                            type="button"
                                            onClick={() =>
                                              setDrillPopup({
                                                title: `${safeText(tl.name)} → ${mName} — Tasks`,
                                                items: mTasks
                                              })
                                            }
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50/70 hover:bg-indigo-100 border border-indigo-200/80 text-left transition cursor-pointer"
                                          >
                                            <span className="w-4 h-4 rounded-full bg-indigo-600 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                                              {getInitials(mName)}
                                            </span>
                                            <span className="font-bold text-slate-800">{mName}</span>
                                            <span className="text-[10px] font-mono font-extrabold text-indigo-700">
                                              ({mTasks.length})
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </td>

                                <td className="px-3 py-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDrillPopup({
                                        title: `${safeText(tl.name)} — Total Tasks (${tlTasks.length})`,
                                        items: tlTasks
                                      })
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white font-extrabold cursor-pointer"
                                  >
                                    {tlTasks.length}
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeReport === 'employees' && (() => {
        const totalExpectedAll = filteredEmployeeMetrics.reduce((s, m) => s + m.expectedMins, 0);
        const totalWorkDoneAll = filteredEmployeeMetrics.reduce((s, m) => s + m.workDoneMins, 0);
        const totalRescheduledTasksAll = filteredEmployeeMetrics.reduce((s, m) => s + m.rescheduledTaskCount, 0);
        const totalRescheduleEventsAll = filteredEmployeeMetrics.reduce((s, m) => s + m.totalRescheduleCount, 0);
        const avgCompletion =
          filteredEmployeeMetrics.length > 0
            ? Math.round(
                filteredEmployeeMetrics.reduce((s, m) => s + m.completionPct, 0) /
                  filteredEmployeeMetrics.length
              )
            : 0;
        const topPerformer = [...filteredEmployeeMetrics].sort(
          (a, b) =>
            b.closed.length + b.solution.length - (a.closed.length + a.solution.length) ||
            b.completionPct - a.completionPct
        )[0];

        return (
          <div className="space-y-4">
            <ReportFilterBar
              filters={draftFilters}
              isOpen={filtersOpen}
              onToggleOpen={() => setFiltersOpen((o) => !o)}
              onSearchChange={handleSearchChange}
              onChange={handleFilterChange}
              onDatePresetChange={handleDatePresetChange}
              onApply={applyFilters}
              onReset={resetFilters}
              activeCount={activeFilterCount}
              hasPendingChanges={hasPendingFilterChanges}
              hasAnyValue={hasDraftValues}
              resultLabel={`Showing ${filteredEmployeeMetrics.length} of ${safeEmployees.length} staff`}
              searchPlaceholder="Search employee, code, designation, department..."
              showDateRange
              showEmployee
              employeeOptions={employeeNameOptions}
              showProject
              projectOptions={safeProjects}
              showDepartment
              departmentOptions={departmentOptions}
              showStatus
              statusField="taskStatus"
              statusLabel="Task Status"
              statusOptions={['Assigned', 'Open', 'Processing', 'Solution Provided', 'Close']}
              showPriority
            />

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs">
                <div className="text-[10.5px] font-bold text-slate-500">Total Expected Time</div>
                <div className="text-base sm:text-[17px] font-black text-indigo-600 mt-1">
                  {totalExpectedAll > 0 ? formatDurationLabel(minutesToHHMM(totalExpectedAll)) : '—'}
                </div>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs">
                <div className="text-[10.5px] font-bold text-slate-500">Total Work Done Time</div>
                <div className="text-base sm:text-[17px] font-black text-emerald-600 mt-1">
                  {totalWorkDoneAll > 0 ? formatDurationLabel(minutesToHHMM(totalWorkDoneAll)) : '—'}
                </div>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs">
                <div className="text-[10.5px] font-bold text-slate-500">Avg Productivity Score</div>
                <div className="text-base sm:text-[17px] font-black text-slate-900 mt-1">{avgCompletion}%</div>
              </div>
              <div className="bg-sky-50/70 rounded-2xl p-3.5 border border-sky-200 shadow-xs">
                <div className="text-[10.5px] font-bold text-sky-700">Rescheduled Tasks</div>
                <div className="text-base sm:text-[17px] font-black text-slate-900 mt-1">
                  {totalRescheduledTasksAll}
                  <span className="text-[10.5px] font-bold text-sky-700 ml-1.5">
                    ({totalRescheduleEventsAll}x)
                  </span>
                </div>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs">
                <div className="text-[10.5px] font-bold text-slate-500">Top Contributor</div>
                <div className="text-[13px] font-black text-amber-600 mt-1 truncate">
                  {topPerformer ? safeText(topPerformer.emp.name) : '—'}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
              <table className="w-full text-left text-[11.5px]">
                <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                  <tr>
                    <th className="px-3.5 py-3">Employee &amp; Role</th>
                    <th className="px-2.5 py-3 text-center">Total</th>
                    <th className="px-2.5 py-3 text-center">Assigned / Open</th>
                    <th className="px-2.5 py-3 text-center">Processing</th>
                    <th className="px-2.5 py-3 text-center">Solution</th>
                    <th className="px-2.5 py-3 text-center">Closed</th>
                    <th className="px-2.5 py-3 text-center">Rescheduled</th>
                    <th className="px-3.5 py-3">Exp vs Work Done</th>
                    <th className="px-3.5 py-3">Productivity</th>
                    <th className="px-3.5 py-3">SLA Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEmployeeMetrics.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-8 text-center text-slate-400">
                        No employee productivity records match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredEmployeeMetrics.map((m) => {
                      const {
                        emp,
                        eTasks,
                        assignedOpen,
                        processing,
                        solution,
                        closed,
                        expectedMins,
                        workDoneMins,
                        isOvertime,
                        completionPct,
                        slaStatus,
                        rescheduledTaskGroups,
                        rescheduledTaskCount,
                        totalRescheduleCount,
                        totalAddedRescheduleMins
                      } = m;
                      return (
                        <tr key={emp.id} className={rescheduledTaskCount > 0 ? 'bg-sky-50/70' : 'hover:bg-slate-50/70'}>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{safeText(emp.name)}</div>
                            <div className="text-[11px] text-slate-500">{safeText(emp.designation)} • {safeText(emp.department)}</div>
                          </td>
                          <td className="px-3 py-3 text-center font-extrabold">{eTasks.length}</td>
                          <td className="px-3 py-3 text-center font-bold">{assignedOpen.length}</td>
                          <td className="px-3 py-3 text-center font-bold text-indigo-700">{processing.length}</td>
                          <td className="px-3 py-3 text-center font-bold text-amber-700">{solution.length}</td>
                          <td className="px-3 py-3 text-center font-bold text-emerald-700">{closed.length}</td>
                          <td className="px-3 py-3 text-center">
                            {rescheduledTaskCount > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setEmpReschPopup({
                                    empName: emp.name,
                                    designation: emp.designation,
                                    groups: rescheduledTaskGroups,
                                    totalReschedules: totalRescheduleCount,
                                    totalExtraMins: totalAddedRescheduleMins
                                  })
                                }
                                className="inline-flex flex-col items-center px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold cursor-pointer"
                              >
                                <span>{rescheduledTaskCount} Task{rescheduledTaskCount === 1 ? '' : 's'} ({totalRescheduleCount}x)</span>
                                <span className="font-mono text-sky-700">
                                  +{minutesToHHMM(totalAddedRescheduleMins)}
                                </span>
                              </button>
                            ) : (
                              <span className="text-slate-400 font-bold">0</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[11px]">
                            <div>Exp: <span className="font-bold">{expectedMins > 0 ? minutesToHHMM(expectedMins) : '0:00'}</span></div>
                            <div>
                              Done:{' '}
                              <span className={`font-extrabold ${workDoneMins === 0 ? 'text-slate-400' : isOvertime ? 'text-rose-600' : 'text-emerald-600'}`}>
                                {workDoneMins > 0 ? minutesToHHMM(workDoneMins) : '—'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 min-w-[115px]">
                            <div className="text-[11px] font-extrabold mb-1">{completionPct}%</div>
                            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div style={{ width: `${completionPct}%` }} className="h-full rounded-full bg-emerald-500" />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-700">
                              {safeText(slaStatus)}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Employee Reschedule Details &amp; Complete History
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Tracks every rescheduled task per employee, total reschedule count, exact reschedule date/time, additional HH:MM, and original vs updated deadlines.
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-xs font-extrabold">
                  {totalRescheduledTasksAll} Rescheduled Task{totalRescheduledTasksAll === 1 ? '' : 's'} ({totalRescheduleEventsAll} Total Reschedules)
                </span>
              </div>

              {filteredEmployeeMetrics.filter((m) => m.rescheduledTaskCount > 0).length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  No rescheduled tasks match the selected filters.
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredEmployeeMetrics
                    .filter((m) => m.rescheduledTaskCount > 0)
                    .map((m) => (
                      <div
                        key={m.emp.id}
                        className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-extrabold text-slate-900">
                              {safeText(m.emp.name)}{' '}
                              <span className="text-[11px] font-semibold text-slate-500">
                                ({safeText(m.emp.designation)})
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-extrabold">
                              Rescheduled Tasks: {m.rescheduledTaskCount}
                            </span>
                            <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">
                              Total Reschedules: {m.totalRescheduleCount}x
                            </span>
                            <span className="px-2.5 py-1 rounded-full bg-white text-sky-700 border border-sky-200 font-mono text-[11px] font-extrabold">
                              Total Extra: +{minutesToHHMM(m.totalAddedRescheduleMins)}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          {m.rescheduledTaskGroups.map((grp) => (
                            <div
                              key={grp.taskCode}
                              className="rounded-xl bg-white border border-sky-200 p-3.5 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono font-extrabold text-indigo-600 text-xs">
                                    {safeText(grp.taskCode)}
                                  </span>
                                  <span className="font-extrabold text-slate-900 text-xs">
                                    {safeText(grp.taskTitle)}
                                  </span>
                                  <StatusBadge status="Rescheduled" />
                                  <StatusBadge status={grp.currentStatus} />
                                </div>
                                <span className="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                                  Rescheduled {grp.records.length} time{grp.records.length === 1 ? '' : 's'}
                                </span>
                              </div>

                              <div className="divide-y divide-slate-100">
                                {grp.records.map((rec, idx) => (
                                  <div
                                    key={rec.id || idx}
                                    className="py-2 first:pt-1 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                  >
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-extrabold text-slate-800">
                                        #{rec.attemptNumber || grp.records.length - idx}
                                      </span>
                                      <span className="text-slate-600">
                                        Rescheduled On:{' '}
                                        <span className="font-bold text-slate-900">
                                          {safeText(rec.rescheduledOn, '—')}
                                        </span>
                                      </span>
                                      <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-mono font-bold text-[10px]">
                                        Additional: {safeText(rec.additionalTime)}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-slate-600">
                                      <span>
                                        Original:{' '}
                                        <span className="font-bold text-slate-800">
                                          {safeText(rec.previousDeadlineAt) || formatDurationLabel(rec.originalDeadline)}
                                        </span>
                                      </span>
                                      <span>
                                        Updated Deadline:{' '}
                                        <span className="font-extrabold text-sky-700">
                                          {safeText(rec.updatedDeadlineAt) || formatDurationLabel(rec.rescheduledDeadline)}
                                        </span>
                                      </span>
                                      <span>
                                        By <span className="font-bold text-slate-800">{safeText(rec.managerName)}</span>
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {empReschPopup && (
              <div
                onClick={() => setEmpReschPopup(null)}
                className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-hidden shadow-2xl border border-slate-200 flex flex-col"
                >
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        Reschedule Details — {safeText(empReschPopup.empName)}
                      </div>
                      <div className="text-xs text-slate-500">
                        {safeText(empReschPopup.designation)} • {empReschPopup.groups.length} Rescheduled Task(s) •{' '}
                        {empReschPopup.totalReschedules} Total Reschedules (+{minutesToHHMM(empReschPopup.totalExtraMins)})
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEmpReschPopup(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                    >
                      <Icon name="x" className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="p-5 overflow-y-auto space-y-3">
                    {empReschPopup.groups.map((grp) => (
                      <div key={grp.taskCode} className="rounded-xl bg-sky-50/70 border border-sky-200 p-3.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-indigo-600">{safeText(grp.taskCode)}</span>
                            <span className="font-extrabold text-slate-900">{safeText(grp.taskTitle)}</span>
                            <StatusBadge status="Rescheduled" />
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                            {grp.records.length}x Rescheduled
                          </span>
                        </div>
                        {grp.records.map((rec, idx) => (
                          <div key={rec.id || idx} className="p-2.5 rounded-lg bg-white border border-sky-200 text-[11px] space-y-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                #{rec.attemptNumber || grp.records.length - idx} • Rescheduled On: {safeText(rec.rescheduledOn)}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-mono font-bold text-[10px]">
                                Additional: {safeText(rec.additionalTime)}
                              </span>
                            </div>
                            <div className="text-slate-600">
                              Original: <span className="font-bold">{safeText(rec.previousDeadlineAt) || formatDurationLabel(rec.originalDeadline)}</span> •{' '}
                              Updated Deadline: <span className="font-bold text-sky-700">{safeText(rec.updatedDeadlineAt) || formatDurationLabel(rec.rescheduledDeadline)}</span> •{' '}
                              By {safeText(rec.managerName)}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {activeReport === 'tasks' && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Showing ${filteredTasksReport.length} of ${safeTasks.length} tasks`}
            searchPlaceholder="Search task code, title, assignee, project..."
            showDateRange
            showEmployee
            employeeOptions={employeeNameOptions}
            showProject
            projectOptions={safeProjects}
            showDepartment
            departmentOptions={departmentOptions}
            showStatus
            statusField="taskStatus"
            statusLabel="Task Status"
            statusOptions={['Assigned', 'Open', 'Processing', 'Solution Provided', 'Close']}
            showPriority
          />

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Task Code</th>
                  <th className="px-4 py-3">Title &amp; Project</th>
                  <th className="px-4 py-3">Assignee</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Expected</th>
                  <th className="px-4 py-3">Work Done</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTasksReport.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-slate-400">
                      No tasks match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredTasksReport
                    .slice((tasksReportPage - 1) * 50, tasksReportPage * 50)
                    .map((t) => {
                    const proj = safeProjects.find((p) => p.id === t.projectId);
                    const expMins = durationToMinutes(t.expectedTime);
                    const doneMins = durationToMinutes(t.workDoneTime);
                    const isOvertime = expMins > 0 && doneMins > expMins;
                    const wasRescheduled = Boolean(t.isRescheduled || t.approvalStatus === 'Rescheduled' || t.additionalTime);
                    return (
                      <tr key={t.id} className={wasRescheduled ? 'bg-sky-50/70' : 'hover:bg-slate-50/70'}>
                        <td className="px-4 py-3 font-mono font-bold text-indigo-600 whitespace-nowrap">{safeText(t.code)}</td>
                        <td className="px-4 py-3 font-bold text-slate-900">
                          <div>{safeText(t.title)}</div>
                          <div className="text-[10.5px] font-semibold text-slate-500 mt-0.5">
                            {proj ? `${safeText(proj.code)} • ${safeText(proj.name)}` : safeText(t.projectId, '—')}
                            {resolveTaskDepartment(t) ? ` • ${resolveTaskDepartment(t)}` : ''}
                          </div>
                          {wasRescheduled && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-extrabold">
                                Rescheduled{t.additionalTime ? ` (+${t.additionalTime})` : ''}
                              </span>
                              {t.rescheduledOn && (
                                <span className="text-[10px] font-semibold text-slate-500">
                                  On: {safeText(t.rescheduledOn)}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{safeText(t.assigneeName)}</td>
                        <td className="px-4 py-3">
                          <PriorityBadge priority={t.priority} />
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div>{formatDurationLabel(t.expectedTime)}</div>
                          {wasRescheduled && t.updatedDeadlineAt && (
                            <div className="text-[10px] font-semibold text-sky-700 mt-0.5">
                              Deadline: {safeText(t.updatedDeadlineAt)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-bold whitespace-nowrap">
                          {t.workDoneTime ? (
                            <span className={isOvertime ? 'text-rose-600' : 'text-emerald-600'}>
                              {formatDurationLabel(t.workDoneTime)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={t.status} />
                            {t.approvalStatus && <StatusBadge status={t.approvalStatus} />}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {filteredTasksReport.length > 50 && (() => {
            const rTotalPages = Math.max(1, Math.ceil(filteredTasksReport.length / 50));
            const rSafePage = Math.min(tasksReportPage, rTotalPages);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50/70 text-[11px] text-slate-600">
                <div className="font-semibold">
                  Showing {(rSafePage - 1) * 50 + 1}–{Math.min(rSafePage * 50, filteredTasksReport.length)} of{' '}
                  {filteredTasksReport.length.toLocaleString()} tasks
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={rSafePage <= 1}
                    onClick={() => setTasksReportPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="font-bold text-slate-800">
                    Page {rSafePage} of {rTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={rSafePage >= rTotalPages}
                    onClick={() => setTasksReportPage((p) => Math.min(rTotalPages, p + 1))}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {activeReport === 'rescheduled' && (() => {
        const reschEmpOptions = Array.from(
          new Set(allRescheduleRecords.map((r) => r.employeeName).filter(Boolean))
        ).sort();
        const reschMgrOptions = Array.from(
          new Set(allRescheduleRecords.map((r) => r.managerName).filter(Boolean))
        ).sort();
        const totalAdditionalMins = filteredRescheduleRecords.reduce(
          (sum, r) => sum + durationToMinutes(r.additionalTime),
          0
        );
        const uniqueTasksCount = new Set(
          filteredRescheduleRecords.map((r) => r.taskCode || r.taskId)
        ).size;

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="bg-sky-50/70 rounded-2xl p-4 border border-sky-200 shadow-xs">
                <div className="text-[11px] font-bold text-sky-700">Total Rescheduled Tasks</div>
                <div className="text-xl font-black text-slate-900 mt-1">
                  {filteredRescheduleRecords.length}
                  {filteredRescheduleRecords.length !== allRescheduleRecords.length && (
                    <span className="text-xs font-bold text-slate-500 ml-1.5">
                      / {allRescheduleRecords.length} total
                    </span>
                  )}
                </div>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs">
                <div className="text-[11px] font-bold text-slate-500">Unique Tasks Rescheduled</div>
                <div className="text-xl font-black text-indigo-600 mt-1">{uniqueTasksCount}</div>
              </div>
              <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs">
                <div className="text-[11px] font-bold text-slate-500">Total Additional Time Given</div>
                <div className="text-xl font-black text-amber-600 mt-1">
                  {totalAdditionalMins > 0 ? formatDurationLabel(minutesToHHMM(totalAdditionalMins)) : '00:00'}
                </div>
              </div>
            </div>

            <ReportFilterBar
              filters={draftFilters}
              isOpen={filtersOpen}
              onToggleOpen={() => setFiltersOpen((o) => !o)}
              onSearchChange={handleSearchChange}
              onChange={handleFilterChange}
              onDatePresetChange={handleDatePresetChange}
              onApply={applyFilters}
              onReset={resetFilters}
              activeCount={activeFilterCount}
              hasPendingChanges={hasPendingFilterChanges}
              hasAnyValue={hasDraftValues}
              resultLabel={`Showing ${filteredRescheduleRecords.length} of ${allRescheduleRecords.length} logs`}
              searchPlaceholder="Search task, employee, project, manager..."
              showDateRange
              showEmployee
              employeeOptions={reschEmpOptions}
              showManager
              managerOptions={reschMgrOptions}
              showProject
              projectOptions={safeProjects}
              showDepartment
              departmentOptions={departmentOptions}
              showStatus
              statusField="taskStatus"
              statusLabel="Task Status"
              statusOptions={['Assigned', 'Open', 'Processing', 'Solution Provided', 'Close']}
              showPriority
            />

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
              <table className="w-full text-left text-[11.5px]">
                <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                  <tr>
                    <th className="px-3.5 py-3">Task Name</th>
                    <th className="px-3.5 py-3">Assigned Employee</th>
                    <th className="px-3.5 py-3">Project Name</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">Rescheduled On</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">Original Deadline</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">Updated Deadline</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">Additional Time (HH:MM)</th>
                    <th className="px-3.5 py-3 whitespace-nowrap">Manager Name</th>
                    <th className="px-3.5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRescheduleRecords.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-5 py-10 text-center text-slate-400">
                        No rescheduled tasks found matching the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredRescheduleRecords.map((rec) => {
                      const taskHistoryList = allRescheduleRecords.filter(
                        (r) => r.taskCode === rec.taskCode || r.taskId === rec.taskId
                      );
                      return (
                        <tr key={rec.id} className="bg-sky-50/70 hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold text-indigo-600">{safeText(rec.taskCode)}</span>
                              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold">
                                Rescheduled
                              </span>
                              {taskHistoryList.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setHistoryPopupTask({
                                      taskCode: rec.taskCode,
                                      taskTitle: rec.taskTitle,
                                      records: taskHistoryList
                                    })
                                  }
                                  className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-extrabold hover:bg-indigo-100 cursor-pointer"
                                >
                                  History ({taskHistoryList.length})
                                </button>
                              )}
                            </div>
                            <div className="font-bold text-slate-900 mt-0.5">{safeText(rec.taskTitle)}</div>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-800">{safeText(rec.employeeName)}</td>
                          <td className="px-4 py-3 text-slate-600">{safeText(rec.projectName)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-extrabold text-slate-900">{safeText(rec.rescheduledOn, '—')}</div>
                            <div className="text-[10px] text-slate-500">Attempt #{rec.attemptNumber || 1}</div>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap">
                            <div>{formatDurationLabel(rec.originalDeadline)}</div>
                            {rec.previousDeadlineAt && (
                              <div className="text-[10px] text-slate-500">{safeText(rec.previousDeadlineAt)}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-extrabold text-sky-700 whitespace-nowrap">
                            <div>{safeText(rec.updatedDeadlineAt) || formatDurationLabel(rec.rescheduledDeadline)}</div>
                            {rec.updatedDeadlineAt && (
                              <div className="text-[10px] font-semibold text-slate-500">
                                {formatDurationLabel(rec.rescheduledDeadline)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-mono font-extrabold text-[11px]">
                              {safeText(rec.additionalTime)}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                            {safeText(rec.managerName)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge status="Rescheduled" />
                              <StatusBadge status={rec.currentStatus} />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {historyPopupTask && (
              <div
                onClick={() => setHistoryPopupTask(null)}
                className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-hidden shadow-2xl border border-slate-200 flex flex-col"
                >
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        Complete Reschedule History — {safeText(historyPopupTask.taskCode)}
                      </div>
                      <div className="text-xs text-slate-500">{safeText(historyPopupTask.taskTitle)}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setHistoryPopupTask(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                    >
                      <Icon name="x" className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="p-5 overflow-y-auto space-y-2.5">
                    {historyPopupTask.records.map((entry, idx) => (
                      <div
                        key={entry.id || idx}
                        className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-900">
                            Reschedule #{entry.attemptNumber || historyPopupTask.records.length - idx} • Rescheduled On:{' '}
                            {safeText(entry.rescheduledOn)}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-mono font-bold text-[11px]">
                            Additional Time: {safeText(entry.additionalTime)}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          Updated Deadline:{' '}
                          <span className="font-bold text-sky-700">
                            {safeText(entry.updatedDeadlineAt) || formatDurationLabel(entry.rescheduledDeadline)}
                          </span>{' '}
                          • Manager: <span className="font-bold text-slate-800">{safeText(entry.managerName)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {activeReport === 'projects' && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Showing ${filteredProjectsReport.length} of ${safeProjects.length} projects`}
            searchPlaceholder="Search project code, name, client, domain, TL..."
            showDateRange
            showProject
            projectOptions={safeProjects}
            showEmployee
            employeeLabel="Team Leader"
            employeeOptions={tlNameOptions}
            showDepartment
            departmentOptions={departmentOptions}
            showClient
            clientOptions={safeClients}
            showStatus
            statusField="projectStatus"
            statusLabel="Project Status"
            statusOptions={['Active', 'Completed', 'Inactive']}
          />

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Client &amp; Department</th>
                  <th className="px-4 py-3">Team Leader</th>
                  <th className="px-4 py-3">Timeline</th>
                  <th className="px-4 py-3 text-center">Tasks</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProjectsReport.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-slate-400">
                      No projects match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredProjectsReport.map((p) => {
                    const pTasks = safeTasks.filter((t) => t.projectId === p.id);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-bold text-slate-900">
                          <div>
                            <span className="font-mono text-indigo-600 mr-2">{safeText(p.code)}</span>
                            {safeText(p.name)}
                          </div>
                          <div className="text-[10.5px] font-normal text-slate-500">
                            {safeText(p.domain, '—')} • {safeText(p.country, '—')}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <div className="font-semibold text-slate-800">{safeText(p.clientName)}</div>
                          <div className="text-[10.5px] text-slate-400">{safeText(p.department, '—')}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{safeText(p.projectManagerName)}</td>
                        <td className="px-4 py-3 text-[11px] text-slate-600 whitespace-nowrap">
                          {safeText(p.startDate, '—')} → {safeText(p.endDate, '—')}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setDrillPopup({
                                title: `${safeText(p.code)} • ${safeText(p.name)} — Tasks (${pTasks.length})`,
                                items: pTasks
                              })
                            }
                            className="inline-flex items-center justify-center min-w-[32px] px-2.5 py-0.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white font-extrabold border border-indigo-200 transition cursor-pointer"
                          >
                            {pTasks.length}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={p.status} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeReport === 'completed_projects' && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Total Completed: ${filteredCompletedProjects.length}`}
            searchPlaceholder="Search completed project, client, domain, TL..."
            showDateRange
            showProject
            projectOptions={safeProjects.filter((p) => p.status === 'Completed')}
            showEmployee
            employeeLabel="Team Leader"
            employeeOptions={tlNameOptions}
            showDepartment
            departmentOptions={departmentOptions}
            showClient
            clientOptions={safeClients}
          />

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Domain &amp; Country</th>
                  <th className="px-4 py-3">Team Leader</th>
                  <th className="px-4 py-3">Timeline</th>
                  <th className="px-3 py-3 text-center">Tasks</th>
                  <th className="px-4 py-3">SLA Hours</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCompletedProjects.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-slate-400">
                      No completed projects match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredCompletedProjects.map((p) => {
                    const pTasks = safeTasks.filter((t) => t.projectId === p.id);
                    const expM = pTasks.reduce((s, t) => s + durationToMinutes(t.expectedTime), 0);
                    const doneM = pTasks.reduce((s, t) => s + durationToMinutes(t.workDoneTime), 0);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">
                            <span className="font-mono text-indigo-600 mr-2">{safeText(p.code)}</span>
                            {safeText(p.name)}
                          </div>
                          <div className="text-[10.5px] text-slate-400">{safeText(p.description)}</div>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-700">{safeText(p.clientName, '—')}</td>
                        <td className="px-4 py-3 text-slate-600">
                          <div>{safeText(p.domain, '—')}</div>
                          <div className="text-[10.5px] text-slate-400">{safeText(p.country, '—')}</div>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-700">
                          {safeText(p.projectManagerName, '—')}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-600 whitespace-nowrap">
                          {safeText(p.startDate, '—')} → {safeText(p.endDate, '—')}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setDrillPopup({
                                title: `${safeText(p.code)} • ${safeText(p.name)} — Tasks (${pTasks.length})`,
                                items: pTasks
                              })
                            }
                            className="inline-flex items-center justify-center min-w-[32px] px-2.5 py-0.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white font-extrabold border border-indigo-200 transition cursor-pointer"
                          >
                            {pTasks.length}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-[11px] whitespace-nowrap">
                          <div>Exp: <span className="font-bold">{expM > 0 ? minutesToHHMM(expM) : '—'}</span></div>
                          <div>Done: <span className="font-extrabold text-emerald-600">{doneM > 0 ? minutesToHHMM(doneM) : '—'}</span></div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={p.status} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeReport === 'clients' && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Showing ${filteredClientsReport.length} of ${safeClients.length} clients`}
            searchPlaceholder="Search client ID, name, SPOC, GSTIN, city..."
            showProject
            projectOptions={safeProjects}
            showDepartment
            departmentOptions={departmentOptions}
            showCity
            cityOptions={cityOptions}
            showStatus
            statusField="taskStatus"
            statusLabel="Client Status"
            statusOptions={['Active', 'Inactive']}
          />

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Client ID</th>
                  <th className="px-4 py-3">Client Name</th>
                  <th className="px-4 py-3">SPOC</th>
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3 text-center">Linked Projects</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredClientsReport.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                      No clients match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredClientsReport.map((c) => {
                    const cProjects = safeProjects.filter(
                      (p) =>
                        p.clientId === c.id ||
                        safeText(p.clientName).toLowerCase() === safeText(c.name).toLowerCase()
                    );
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono font-bold text-indigo-600">{safeText(c.id)}</td>
                        <td className="px-4 py-3 font-bold text-slate-900">{safeText(c.name)}</td>
                        <td className="px-4 py-3 text-slate-600">
                          <div>{safeText(c.contactPerson, '—')}</div>
                          <div className="text-[10.5px] text-slate-400">{safeText(c.phone, '—')}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{safeText(c.city, '—')}</td>
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setDrillPopup({
                                title: `${safeText(c.name)} — Linked Projects (${cProjects.length})`,
                                items: cProjects
                              })
                            }
                            className="inline-flex items-center justify-center min-w-[32px] px-2.5 py-0.5 rounded-xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white font-extrabold border border-indigo-200 transition cursor-pointer"
                          >
                            {cProjects.length}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={c.status} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeReport === 'emergency' && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Showing ${filteredEmergencyReport.length} of ${safeEmergency.length} logs`}
            searchPlaceholder="Search code, emergency task, employee, site, TL..."
            showDateRange
            showEmployee
            employeeOptions={employeeNameOptions}
            showProject
            projectOptions={safeProjects}
            showDepartment
            departmentOptions={departmentOptions}
            showApproval
            approvalOptions={['Pending TL Approval', 'Approved', 'Rescheduled']}
            showStatus
            statusField="taskStatus"
            statusLabel="Work Status"
            statusOptions={['In Progress', 'Completed']}
          />

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Emergency Task</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Site Location</th>
                  <th className="px-4 py-3">Work Status</th>
                  <th className="px-4 py-3">TL Approval</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmergencyReport.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                      No emergency task logs match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredEmergencyReport.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono font-bold text-rose-600 whitespace-nowrap">{safeText(e.code)}</td>
                      <td className="px-4 py-3 font-bold text-slate-900">
                        <div>{safeText(e.title)}</div>
                        <div className="text-[10.5px] font-normal text-slate-500">{safeText(e.projectName)}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{safeText(e.employeeName)}</td>
                      <td className="px-4 py-3 text-slate-600">{safeText(e.clientLocation)}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={e.workStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={e.approvalStatus} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeReport === 'password_changes' && isAdmin && (
        <div className="space-y-4">
          <ReportFilterBar
            filters={draftFilters}
            isOpen={filtersOpen}
            onToggleOpen={() => setFiltersOpen((o) => !o)}
            onSearchChange={handleSearchChange}
            onChange={handleFilterChange}
            onDatePresetChange={handleDatePresetChange}
            onApply={applyFilters}
            onReset={resetFilters}
            activeCount={activeFilterCount}
            hasPendingChanges={hasPendingFilterChanges}
            hasAnyValue={hasDraftValues}
            resultLabel={`Showing ${filteredPasswordChangeLogs.length} of ${safePasswordChangeLogs.length} Events`}
            searchPlaceholder="Search Employee Name, User ID, Department, Status..."
            showDateRange
            showEmployee
            employeeOptions={passwordEmployeeOptions}
            showDepartment
            departmentOptions={passwordDepartmentOptions}
          />

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Employee Name</th>
                  <th className="px-4 py-3">User ID</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Date of Password Change</th>
                  <th className="px-4 py-3">Time of Password Change</th>
                  <th className="px-4 py-3">Last Changed Date &amp; Time</th>
                  <th className="px-4 py-3">Current Password</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPasswordChangeLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-slate-400">
                      {safePasswordChangeLogs.length === 0
                        ? 'No password changes or resets have been recorded yet.'
                        : 'No password change history records match the selected filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredPasswordChangeLogs.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-slate-900 whitespace-nowrap">
                        {safeText(rec.employeeName, '—')}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                        {safeText(rec.userId, '—')}
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {safeText(rec.department, '—')}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                        {safeText(rec.date, '—')}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                        {safeText(rec.time, '—')}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                        {safeText(rec.lastChangedDisplay, '—')}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-slate-600 tracking-widest">
                            {rec.currentPasswordStatus === 'Active' ? '••••••••' : '—'}
                          </span>
                          {isAdmin && typeof onAdminResetPassword === 'function' && (
                            <button
                              type="button"
                              onClick={() => openAdminResetModal(rec)}
                              title="Passwords are securely hashed and cannot be viewed in plain text. Click to reset as Admin."
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10.5px] font-bold cursor-pointer transition"
                            >
                              <Icon name="shield" className="w-3 h-3" />
                              Reset Password
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold border ${
                            rec.currentPasswordStatus === 'Active'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {safeText(rec.currentPasswordStatus, 'Inactive')}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adminResetTarget && isAdmin && (
        <div
          onClick={() => setAdminResetTarget(null)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Admin Password Reset</h3>
                <p className="text-[11px] text-slate-500">
                  User: <strong>{safeText(adminResetTarget.employeeName)}</strong> ({safeText(adminResetTarget.userId)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdminResetTarget(null)}
                aria-label="Close Admin Password Reset"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11.5px] text-amber-900 leading-relaxed">
              <strong>Security Protection:</strong> Existing passwords are stored as one-way salted SHA-256 hashes and cannot be viewed or decrypted. You can securely assign a new password below.
            </div>

            {adminResetError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                {adminResetError}
              </div>
            )}
            {adminResetSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                {adminResetSuccess}
              </div>
            )}

            <form onSubmit={handleSubmitAdminPasswordReset} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">New Password *</label>
                <div className="relative">
                  <input
                    type={adminResetShowPass ? 'text' : 'password'}
                    required
                    value={adminResetNewPass}
                    onChange={(e) => setAdminResetNewPass(e.target.value)}
                    placeholder="Enter new password (min 4 chars)"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-200 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setAdminResetShowPass((s) => !s)}
                    aria-label={adminResetShowPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                  >
                    <Icon name={adminResetShowPass ? 'eyeOff' : 'eye'} className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password *</label>
                <input
                  type={adminResetShowPass ? 'text' : 'password'}
                  required
                  value={adminResetConfirmPass}
                  onChange={(e) => setAdminResetConfirmPass(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdminResetTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adminResetBusy}
                  className="px-5 py-2 rounded-xl tf-brand-btn text-white text-xs font-extrabold cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {adminResetBusy ? 'Resetting...' : 'Reset Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {drillPopup && (
        <div
          onClick={() => setDrillPopup(null)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">{safeText(drillPopup.title)}</h3>
              <button
                type="button"
                onClick={() => setDrillPopup(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            {(Array.isArray(drillPopup.items) ? drillPopup.items : []).length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No records found for this count.</div>
            ) : (
              <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Document / Title</th>
                      <th className="px-4 py-3">Owner / Assignee</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(Array.isArray(drillPopup.items) ? drillPopup.items : []).map((doc, idx) => (
                      <tr key={doc.id || idx}>
                        <td className="px-4 py-3 font-mono font-bold text-indigo-600">{safeText(doc.code || doc.id)}</td>
                        <td className="px-4 py-3 font-bold text-slate-900">{safeText(doc.name || doc.title)}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {safeText(doc.assigneeName || doc.projectManagerName, '—')}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={doc.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 13. USER MANAGEMENT VIEW
// ============================================================================
function UserManagementView({ users = [], employees = [], onCreateUser, onUpdateUser, onDeleteUser }) {
  const safeUsers = Array.isArray(users) ? users : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];

  const [activeSubView, setActiveSubView] = useState('users');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('123');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('Employee');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [status, setStatus] = useState('Active');
  const [formPermissions, setFormPermissions] = useState(() => buildRolePermissions('Employee'));

  const [matrixRole, setMatrixRole] = useState('Team Leader');
  const [matrixPerms, setMatrixPerms] = useState(() => buildRolePermissions('Team Leader'));
  const [authSavedBanner, setAuthSavedBanner] = useState('');

  useEffect(() => {
    const sample = safeUsers.find((u) => u.role === matrixRole && u.permissions);
    setMatrixPerms(
      sample?.permissions
        ? JSON.parse(JSON.stringify(sample.permissions))
        : buildRolePermissions(matrixRole)
    );
  }, [matrixRole, safeUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeUsers.filter((u) => {
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (
        q &&
        !safeText(u.username).toLowerCase().includes(q) &&
        !safeText(u.fullName).toLowerCase().includes(q) &&
        !safeText(u.phone).toLowerCase().includes(q) &&
        !safeText(u.email).toLowerCase().includes(q) &&
        !safeText(u.role).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeUsers, search, roleFilter, statusFilter]);

  const openAddUser = () => {
    setEditingUser(null);
    setUsername('');
    setPassword('');
    setFullName('');
    setRole('Employee');
    setPhone(safeText(safeEmployees[1]?.phone));
    setEmail(safeText(safeEmployees[1]?.email));
    setEmployeeId(safeEmployees[1]?.id || '');
    setStatus('Active');
    setShowPassword(false);
    setFormPermissions(buildRolePermissions('Employee'));
    setModalOpen(true);
  };

  const openEditUser = (u) => {
    setEditingUser(u);
    setUsername(safeText(u.username));
    setPassword('');
    setFullName(safeText(u.fullName));
    const linked = safeEmployees.find((emp) => emp.id === u.employeeId);
    setRole(safeText(u.role, 'Employee'));
    setPhone(safeText(u.phone || linked?.phone));
    setEmail(safeText(u.email || linked?.email));
    setEmployeeId(safeText(u.employeeId));
    setStatus(safeText(u.status, 'Active'));
    setShowPassword(false);
    setFormPermissions(
      u.permissions ? JSON.parse(JSON.stringify(u.permissions)) : buildRolePermissions(u.role || 'Employee')
    );
    setModalOpen(true);
  };

  const toggleMatrixPerm = (modKey, actionKey) => {
    setMatrixPerms((prev) => {
      const currentMod = prev[modKey] || {
        view: false,
        create: false,
        edit: false,
        delete: false,
        approve: false
      };
      return { ...prev, [modKey]: { ...currentMod, [actionKey]: !currentMod[actionKey] } };
    });
  };

  const applyRoleMatrixToUsers = () => {
    const cloned = JSON.parse(JSON.stringify(matrixPerms));
    safeUsers.forEach((u) => {
      if (u.role === matrixRole) {
        onUpdateUser?.(u.id, { permissions: cloned });
      }
    });
    setAuthSavedBanner(`Authorization saved for all ${matrixRole} accounts!`);
    setTimeout(() => setAuthSavedBanner(''), 2500);
  };

  const handleSubmitUser = (e) => {
    e.preventDefault();
    if (!username.trim() || !fullName.trim()) return;
    if (!editingUser && !password.trim()) return;
    const linked = safeEmployees.find((emp) => emp.id === employeeId);
    const resolvedPhone = phone.trim() || safeText(linked?.phone);
    const resolvedEmail = email.trim() || safeText(linked?.email);
    const payload = {
      username: username.trim(),
      fullName: fullName.trim(),
      role,
      phone: resolvedPhone,
      email: resolvedEmail,
      employeeId: role === 'Admin' ? '' : employeeId,
      status,
      permissions: formPermissions
    };
    if (password.trim()) {
      payload.newPassword = password;
    }
    if (editingUser) onUpdateUser?.(editingUser.id, payload);
    else onCreateUser?.(payload);
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div style={{ backgroundColor: 'var(--tf-primary-soft)', color: 'var(--tf-primary)' }} className="p-2 rounded-xl">
            <Icon name="users" className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">User Management &amp; Authorization</h2>
            <p className="text-[11.5px] text-slate-500">
              Manage system accounts, role assignments, and granular module authorization permissions.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/70">
            <button
              type="button"
              onClick={() => setActiveSubView('users')}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-extrabold cursor-pointer transition ${
                activeSubView === 'users' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Users ({safeUsers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSubView('authorization')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11.5px] font-extrabold cursor-pointer transition ${
                activeSubView === 'authorization' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Icon name="shield" className="w-3.5 h-3.5 text-indigo-600" />
              Authorization
            </button>
          </div>

          {activeSubView === 'users' && (
            <button
              type="button"
              onClick={openAddUser}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-bold cursor-pointer"
            >
              <Icon name="plus" className="w-3.5 h-3.5" />
              New User
            </button>
          )}
        </div>
      </div>

      {activeSubView === 'users' && (
        <>
          <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user, full name, role..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
              >
                <option value="ALL">All Roles</option>
                <option value="Admin">Admin</option>
                <option value="Manager">Manager</option>
                <option value="Team Leader">Team Leader</option>
                <option value="Employee">Employee</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Username</th>
                  <th className="px-4 py-3">Full Name</th>
                  <th className="px-4 py-3">Phone Number</th>
                  <th className="px-4 py-3">Registered Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Linked Employee</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const linkedEmp = safeEmployees.find((e) => e.id === u.employeeId);
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td style={{ color: 'var(--tf-primary)' }} className="px-4 py-3 font-mono font-bold">
                        {safeText(u.username)}
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-900">{safeText(u.fullName)}</td>
                      <td className="px-4 py-3 font-mono text-slate-700">
                        {safeText(u.phone || linkedEmp?.phone, '—')}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {safeText(u.email || linkedEmp?.email, '—')}
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10.5px] font-bold">
                          {safeText(u.role)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {linkedEmp ? `${safeText(linkedEmp.code || linkedEmp.id)} • ${safeText(linkedEmp.name)}` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={u.status || 'Active'} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUser(u)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 cursor-pointer"
                          >
                            <Icon name="edit" className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUser(u)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                          >
                            <Icon name="trash" className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {activeSubView === 'authorization' && (
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {['Admin', 'Manager', 'Team Leader', 'Employee'].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setMatrixRole(r)}
                  className={`px-3 py-1.5 rounded-xl text-[11.5px] font-extrabold cursor-pointer border transition ${
                    matrixRole === r
                      ? 'tf-brand-btn text-white border-transparent'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {r} Permissions
                </button>
              ))}
              <button
                type="button"
                onClick={() => setMatrixPerms(buildRolePermissions(matrixRole))}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11.5px] font-bold text-slate-700 cursor-pointer"
              >
                Reset {matrixRole} Preset
              </button>
            </div>

            <div className="flex items-center gap-2">
              {authSavedBanner && (
                <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                  {authSavedBanner}
                </span>
              )}
              <button
                type="button"
                onClick={applyRoleMatrixToUsers}
                className="px-3.5 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-extrabold cursor-pointer"
              >
                Save Authorization
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200/80">
            <table className="w-full text-left text-[11.5px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">Module</th>
                  {USER_AUTH_ACTIONS.map((act) => (
                    <th key={act} className="px-3.5 py-3 text-center capitalize">
                      {act}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {USER_AUTH_MODULES.map((mod) => {
                  const rowPerms = matrixPerms[mod.key] || {};
                  const isAdminOnlyModule = mod.key === 'report_password_changes' && matrixRole !== 'Admin';
                  return (
                    <tr key={mod.key} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-bold text-slate-900">
                        <span>{safeText(mod.label)}</span>
                        {mod.key === 'report_password_changes' && (
                          <span className="ml-2 px-1.5 py-0.5 rounded-md bg-violet-50 border border-violet-200 text-[9.5px] font-extrabold text-violet-700">
                            Admin Only
                          </span>
                        )}
                      </td>
                      {USER_AUTH_ACTIONS.map((act) => (
                        <td key={act} className="px-3.5 py-2.5 text-center">
                          <input
                            type="checkbox"
                            disabled={isAdminOnlyModule}
                            checked={isAdminOnlyModule ? false : !!rowPerms[act]}
                            onChange={() => !isAdminOnlyModule && toggleMatrixPerm(mod.key, act)}
                            className={`w-4 h-4 rounded text-indigo-600 ${
                              isAdminOnlyModule ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
                            }`}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingUser ? `Edit User (${safeText(editingUser.username)})` : 'Create New User'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1.5 text-slate-400">
                <Icon name="x" className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitUser} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Username *</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {editingUser ? 'New Password (Optional)' : 'Password *'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required={!editingUser}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingUser ? 'Leave blank to keep current password' : 'Enter password'}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                    >
                      <Icon name={showPassword ? 'eyeOff' : 'eye'} className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Role</label>
                  <select
                    value={role}
                    onChange={(e) => {
                      const nextRole = e.target.value;
                      setRole(nextRole);
                      setFormPermissions(buildRolePermissions(nextRole));
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="Admin">Admin</option>
                    <option value="Manager">Manager</option>
                    <option value="Team Leader">Team Leader</option>
                    <option value="Employee">Employee</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number (User Management)</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g., 9842210011"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Registered Email (Optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g., user@company.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Linked Employee</label>
                  <select
                    value={employeeId}
                    onChange={(e) => {
                      const nextEmpId = e.target.value;
                      setEmployeeId(nextEmpId);
                      const empObj = safeEmployees.find((item) => item.id === nextEmpId);
                      if (empObj?.phone && !phone.trim()) setPhone(empObj.phone);
                      if (empObj?.email && !email.trim()) setEmail(empObj.email);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="">-- None --</option>
                    {safeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {safeText(emp.code || emp.id)} • {safeText(emp.name)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <Icon name="shield" className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Screen Access Permission (Modules &amp; Sub-Screens)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setFormPermissions(buildRolePermissions(role))}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    Reset {role} Default
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100 sticky top-0 z-10">
                      <tr>
                        <th className="px-3.5 py-2.5">Screen / Module</th>
                        {USER_AUTH_ACTIONS.map((act) => (
                          <th key={act} className="px-2.5 py-2.5 text-center capitalize">
                            {act}
                          </th>
                        ))}
                        <th className="px-2.5 py-2.5 text-center">ALL</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {USER_AUTH_MODULES.map((mod) => {
                        const rowPerms = formPermissions[mod.key] || {};
                        const allChecked = USER_AUTH_ACTIONS.every((a) => !!rowPerms[a]);
                        return (
                          <tr
                            key={mod.key}
                            className={`hover:bg-slate-50/70 ${mod.indent ? 'bg-slate-50/30' : 'bg-white'}`}
                          >
                            <td className={`px-3.5 py-2 ${mod.indent ? 'pl-7 text-slate-700 font-semibold' : 'font-extrabold text-slate-900'}`}>
                              {mod.indent ? `↳ ${safeText(mod.label)}` : safeText(mod.label)}
                            </td>
                            {USER_AUTH_ACTIONS.map((act) => (
                              <td key={act} className="px-2 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={!!rowPerms[act]}
                                  onChange={() =>
                                    setFormPermissions((prev) => {
                                      const currentMod = prev[mod.key] || {
                                        view: false,
                                        create: false,
                                        edit: false,
                                        delete: false,
                                        approve: false
                                      };
                                      return {
                                        ...prev,
                                        [mod.key]: { ...currentMod, [act]: !currentMod[act] }
                                      };
                                    })
                                  }
                                  className="w-3.5 h-3.5 rounded text-indigo-600 cursor-pointer"
                                />
                              </td>
                            ))}
                            <td className="px-2 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={allChecked}
                                onChange={() => {
                                  const nextVal = !allChecked;
                                  setFormPermissions((prev) => ({
                                    ...prev,
                                    [mod.key]: {
                                      view: nextVal,
                                      create: nextVal,
                                      edit: nextVal,
                                      delete: nextVal,
                                      approve: nextVal
                                    }
                                  }));
                                }}
                                className="w-3.5 h-3.5 rounded text-indigo-600 cursor-pointer"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-xl tf-brand-btn text-white text-xs font-bold">
                  Save User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDeleteUser && (
        <div
          onClick={() => setConfirmDeleteUser(null)}
          className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-base font-extrabold text-slate-900">Delete User Account?</h3>
            <p className="text-xs text-slate-600">
              Are you sure you want to remove <strong>{safeText(confirmDeleteUser.fullName)}</strong> ({safeText(confirmDeleteUser.username)})?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteUser?.(confirmDeleteUser.id);
                  setConfirmDeleteUser(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 14. NEXORA AI ASSISTANT
// ============================================================================
const BOT_SIZE_LEVELS = [
  { id: 'small', short: 'S', label: 'Small', scale: 0.72 },
  { id: 'medium', short: 'M', label: 'Medium', scale: 0.88 },
  { id: 'large', short: 'L', label: 'Large', scale: 1.0 },
  { id: 'xlarge', short: 'XL', label: 'Extra Large', scale: 1.18 }
];

function normalizeBotScale(botSize) {
  if (typeof botSize === 'number' && !Number.isNaN(botSize)) {
    return Math.min(1.4, Math.max(0.6, botSize));
  }
  const found = BOT_SIZE_LEVELS.find((l) => l.id === botSize);
  return found ? found.scale : 1.0;
}

function NexoraRobotAvatar({ thinking = false, smiling = false, size = 'md', botSize = 1.0 }) {
  try {
    const isSmall = size === 'sm';
    const numericScale = isSmall ? 1 : normalizeBotScale(botSize);
    const basePx = isSmall ? 44 : Math.round(88 * numericScale);
    const brandGradient =
      'linear-gradient(135deg, var(--tf-primary, #4f46e5), var(--tf-secondary, #0d9488))';

    return (
      <div
        style={{ width: `${basePx}px`, height: `${basePx}px` }}
        className={`relative inline-flex items-center justify-center select-none transition-all duration-300 ${
          smiling ? 'animate-bounce scale-105' : thinking ? '-rotate-6' : 'hover:scale-105'
        }`}
      >
        {!isSmall && (
          <div className="absolute -top-5 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none z-10">
            <span
              style={{
                background: brandGradient,
                boxShadow: '0 0 14px var(--tf-primary, #4f46e5)'
              }}
              className="px-1.5 py-0.5 rounded-full text-white text-[9px] leading-none font-black border-2 border-white animate-bounce"
            >
              ♥
            </span>
            <span
              style={{ backgroundColor: 'var(--tf-primary, #4f46e5)' }}
              className="w-1 h-2.5 rounded-full"
            />
          </div>
        )}

        <span
          aria-hidden="true"
          style={{
            background: brandGradient,
            boxShadow: '0 0 14px var(--tf-primary, #4f46e5)'
          }}
          className={`absolute top-1/2 -translate-y-1/2 rounded-full border-2 border-white ${
            isSmall ? '-left-1.5 w-2 h-4' : '-left-2.5 w-4 h-9'
          }`}
        />
        <span
          aria-hidden="true"
          style={{
            background: brandGradient,
            boxShadow: '0 0 14px var(--tf-secondary, #0d9488)'
          }}
          className={`absolute top-1/2 -translate-y-1/2 rounded-full border-2 border-white ${
            isSmall ? '-right-1.5 w-2 h-4' : '-right-2.5 w-4 h-9'
          }`}
        />

        {!isSmall && smiling && (
          <span
            aria-hidden="true"
            className="absolute -left-4 bottom-2 text-base pointer-events-none animate-bounce"
          >
            👋
          </span>
        )}

        <div
          style={{
            borderColor: 'var(--tf-primary-border, #c7d2fe)',
            background:
              'linear-gradient(180deg, #ffffff 45%, var(--tf-primary-soft, #eef2ff) 100%)'
          }}
          className={`w-full h-full border-[2.5px] shadow-2xl flex items-center justify-center ${
            isSmall ? 'rounded-2xl p-1' : 'rounded-[32px] p-2'
          }`}
        >
          <div
            className={`w-full h-full bg-gradient-to-b from-slate-900 via-slate-950 to-black flex flex-col items-center justify-center relative overflow-hidden ${
              isSmall ? 'rounded-xl gap-0.5' : 'rounded-[24px] gap-1.5'
            }`}
          >
            <span
              aria-hidden="true"
              className="absolute -top-2.5 -left-2 w-12 h-6 bg-white/15 rounded-full rotate-[-18deg] pointer-events-none"
            />

            <div className={`flex items-center justify-center ${isSmall ? 'gap-2' : 'gap-3.5'}`}>
              {smiling ? (
                <>
                  <span
                    style={{ color: 'var(--tf-primary-border, #c7d2fe)' }}
                    className={`font-black leading-none ${isSmall ? 'text-xs' : 'text-lg'}`}
                  >
                    ◠
                  </span>
                  <span
                    style={{ color: 'var(--tf-primary-border, #c7d2fe)' }}
                    className={`font-black leading-none ${isSmall ? 'text-xs' : 'text-lg'}`}
                  >
                    ◠
                  </span>
                </>
              ) : thinking ? (
                <>
                  <span
                    style={{ backgroundColor: 'var(--tf-primary, #4f46e5)' }}
                    className={`rounded-full animate-bounce ${isSmall ? 'w-1.5 h-1.5' : 'w-3 h-3'}`}
                  />
                  <span
                    style={{ backgroundColor: 'var(--tf-secondary, #0d9488)' }}
                    className={`rounded-full animate-bounce [animation-delay:150ms] ${
                      isSmall ? 'w-1.5 h-1.5' : 'w-3 h-3'
                    }`}
                  />
                </>
              ) : (
                <>
                  <span
                    style={{
                      backgroundColor: 'var(--tf-primary-border, #c7d2fe)',
                      boxShadow: '0 0 10px var(--tf-primary, #4f46e5)'
                    }}
                    className={`relative rounded-full ${isSmall ? 'w-2.5 h-2.5' : 'w-4 h-4'}`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 rounded-full bg-white ${
                        isSmall ? 'w-1 h-1' : 'w-1.5 h-1.5'
                      }`}
                    />
                    {!isSmall && (
                      <span className="absolute bottom-0.5 right-0.5 w-1 h-1 rounded-full bg-white/80" />
                    )}
                  </span>
                  <span
                    style={{
                      backgroundColor: 'var(--tf-primary-border, #c7d2fe)',
                      boxShadow: '0 0 10px var(--tf-primary, #4f46e5)'
                    }}
                    className={`relative rounded-full ${isSmall ? 'w-2.5 h-2.5' : 'w-4 h-4'}`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 rounded-full bg-white ${
                        isSmall ? 'w-1 h-1' : 'w-1.5 h-1.5'
                      }`}
                    />
                    {!isSmall && (
                      <span className="absolute bottom-0.5 right-0.5 w-1 h-1 rounded-full bg-white/80" />
                    )}
                  </span>
                </>
              )}
            </div>

            <div className={`flex items-center justify-center ${isSmall ? 'gap-1' : 'gap-2'}`}>
              <span
                style={{ backgroundColor: 'var(--tf-primary, #4f46e5)' }}
                className={`rounded-full opacity-80 blur-[0.4px] ${isSmall ? 'w-1.5 h-1' : 'w-3 h-1.5'}`}
              />
              {smiling ? (
                <span
                  style={{ backgroundColor: 'var(--tf-secondary, #0d9488)' }}
                  className={`rounded-b-full border-b border-white ${
                    isSmall ? 'w-2.5 h-1.5' : 'w-4 h-2.5'
                  }`}
                />
              ) : (
                <span
                  style={{ color: 'var(--tf-primary-border, #c7d2fe)' }}
                  className={`font-black leading-none tracking-tighter ${
                    isSmall ? 'text-[9px]' : 'text-xs'
                  }`}
                >
                  ω
                </span>
              )}
              <span
                style={{ backgroundColor: 'var(--tf-primary, #4f46e5)' }}
                className={`rounded-full opacity-80 blur-[0.4px] ${isSmall ? 'w-1.5 h-1' : 'w-3 h-1.5'}`}
              />
            </div>
          </div>
        </div>
      </div>
    );
  } catch {
    return null;
  }
}

function NexoraAiAssistant({
  enabled = true,
  botSize = 'medium',
  currentUser,
  clients = [],
  projects = [],
  tasks = [],
  emergencyTasks = [],
  employees = [],
  users = [],
  rescheduleLogs = [],
  passwordChangeLogs = [],
  isOpen,
  setIsOpen,
  containerRef
}) {
  const safeClients = Array.isArray(clients) ? clients : [];
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeEmergency = Array.isArray(emergencyTasks) ? emergencyTasks : [];
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const safeUsers = Array.isArray(users) ? users : [];
  const safeReschedules = Array.isArray(rescheduleLogs) ? rescheduleLogs : [];
  const safePasswordChanges = Array.isArray(passwordChangeLogs) ? passwordChangeLogs : [];

  const [hovered, setHovered] = useState(false);
  const [periodicPrompt, setPeriodicPrompt] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [inputText, setInputText] = useState('');
  const [voiceAutoSpeak, setVoiceAutoSpeak] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [interimSpeech, setInterimSpeech] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [voiceError, setVoiceError] = useState('');
  const chipsContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const speechRecRef = useRef(null);

  const [messages, setMessages] = useState(() => [
    {
      id: 'welcome-msg',
      sender: 'bot',
      text: "Hi! I'm the Nexora AI Report & Voice Assistant 👋 Pick a question below, type, or click the Mic button to ask about any report.",
      speechText:
        'Hi! I am the Nexora AI Report and Voice Assistant. Pick a question below, type, or click the microphone button to ask about any report.',
      time: formatClockNow()
    }
  ]);

  const quickPrompts = [
    'Analyze all reports',
    'Pending Emergency approvals?',
    'Manager & Team Leader summary?',
    'Projects by Country and Client?'
  ];
  const isRoleAllowed =
    currentUser?.role === 'Team Leader' ||
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'Manager';

  const updateOpenState = (nextVal) => {
    if (!nextVal) {
      try {
        speechRecRef.current?.stop?.();
      } catch {}
      stopVoiceReply();
      setIsListening(false);
      setSpeakingMsgId(null);
    }
    if (typeof setIsOpen === 'function') {
      setIsOpen(nextVal);
    }
  };

  useEffect(() => {
    return () => {
      try {
        speechRecRef.current?.stop?.();
      } catch {}
      stopVoiceReply();
    };
  }, []);

  useEffect(() => {
    if (!enabled || !isRoleAllowed) {
      updateOpenState(false);
      setPeriodicPrompt(false);
      setHovered(false);
      return;
    }
    const timer = setInterval(() => {
      if (!isOpen) {
        setPeriodicPrompt(true);
        setTimeout(() => setPeriodicPrompt(false), 7000);
      }
    }, 90000);
    return () => clearInterval(timer);
  }, [enabled, isRoleAllowed, isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, thinking, isOpen]);

  if (!enabled || !isRoleAllowed) return null;

  const scrollChips = (dir) => {
    if (!chipsContainerRef.current) return;
    chipsContainerRef.current.scrollBy({
      left: dir === 'left' ? -160 : 160,
      behavior: 'smooth'
    });
  };

  const speakBotMessage = (msgId, speechText) => {
    if (!isSpeechSynthesisSupported()) {
      setVoiceError('Voice playback is not supported in this browser.');
      return;
    }
    if (speakingMsgId === msgId) {
      stopVoiceReply();
      setSpeakingMsgId(null);
      return;
    }
    speakVoiceReply(speechText, {
      onStart: () => setSpeakingMsgId(msgId),
      onEnd: () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev)),
      onError: () => setSpeakingMsgId((prev) => (prev === msgId ? null : prev))
    });
  };

  const sendMessage = (textToSend, { forceSpeak = false } = {}) => {
    const clean = safeText(textToSend).trim();
    if (!clean || thinking) return;
    setVoiceError('');

    setMessages((prev) => [
      ...(Array.isArray(prev) ? prev : []),
      { id: `u-${Date.now()}`, sender: 'user', text: clean, time: formatClockNow() }
    ]);
    setInputText('');
    setThinking(true);

    setTimeout(() => {
      const reply = analyzeReportsAndAnswer(clean, {
        activeReport: 'hub',
        currentUser,
        clients: safeClients,
        projects: safeProjects,
        tasks: safeTasks,
        emergencyTasks: safeEmergency,
        employees: safeEmployees,
        users: safeUsers,
        reschedules: safeReschedules,
        passwordChanges: safePasswordChanges
      });
      const botMsgId = `b-${Date.now() + 1}`;
      setMessages((prev) => [
        ...(Array.isArray(prev) ? prev : []),
        {
          id: botMsgId,
          sender: 'bot',
          text: reply.text,
          speechText: reply.speechText,
          time: formatClockNow()
        }
      ]);
      setThinking(false);
      if (forceSpeak || voiceAutoSpeak) {
        speakBotMessage(botMsgId, reply.speechText);
      }
    }, 350);
  };

  const toggleVoiceMic = () => {
    setVoiceError('');
    if (isListening) {
      try {
        speechRecRef.current?.stop?.();
      } catch {}
      setIsListening(false);
      setInterimSpeech('');
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setVoiceError('Voice input requires Chrome, Edge, or Safari.');
      return;
    }
    stopVoiceReply();
    setSpeakingMsgId(null);
    setInterimSpeech('');
    setIsListening(true);
    speechRecRef.current = startVoiceCapture({
      onInterim: (interim) => setInterimSpeech(interim),
      onResult: (transcript) => {
        setIsListening(false);
        setInterimSpeech('');
        sendMessage(transcript, { forceSpeak: true });
      },
      onError: (errMsg) => {
        setIsListening(false);
        setInterimSpeech('');
        setVoiceError(errMsg);
      },
      onEnd: () => setIsListening(false)
    });
  };

  const showAboveBubble = !isOpen && (hovered || periodicPrompt);
  const aboveBubbleText =
    currentUser?.role === 'Admin' ? 'Need any help, Administrator? 😊' : 'May I help you? 😊';

  try {
    return (
      <div ref={containerRef} className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
        {isOpen && (
          <div className="w-[min(350px,calc(100vw-2rem))] rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div
              style={{
                background:
                  'linear-gradient(135deg, var(--tf-primary, #4f46e5), var(--tf-secondary, #0d9488))'
              }}
              className="pl-4 pr-3.5 py-2.5 text-white flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="shrink-0 pl-0.5">
                  <NexoraRobotAvatar thinking={thinking} smiling={false} size="sm" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-extrabold leading-tight truncate">Nexora AI Assistant</div>
                  <div className="text-[10.5px] text-white/85 mt-0.5 truncate">
                    {isListening ? 'Listening...' : 'Report Analysis & Voice Enabled'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title={voiceAutoSpeak ? 'Mute Voice Replies' : 'Enable Voice Replies'}
                  aria-label="Toggle voice replies"
                  onClick={() => {
                    const next = !voiceAutoSpeak;
                    setVoiceAutoSpeak(next);
                    if (!next) {
                      stopVoiceReply();
                      setSpeakingMsgId(null);
                    }
                  }}
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                >
                  <Icon name={voiceAutoSpeak ? 'volume' : 'volumeOff'} className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => updateOpenState(false)}
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
                >
                  <Icon name="x" className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-3.5 space-y-2.5 max-h-72 overflow-y-auto bg-slate-50/70">
              {(Array.isArray(messages) ? messages : []).map((msg) => {
                const isUser = msg.sender === 'user';
                const isSpeaking = speakingMsgId === msg.id;
                return (
                  <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs whitespace-pre-line leading-relaxed ${
                        isUser
                          ? 'bg-indigo-600 text-white rounded-br-sm font-medium'
                          : 'bg-white text-slate-800 border border-slate-200/80 rounded-bl-sm'
                      }`}
                    >
                      <div>{safeText(msg.text)}</div>
                      {!isUser && (
                        <button
                          type="button"
                          onClick={() => speakBotMessage(msg.id, msg.speechText || msg.text)}
                          className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                        >
                          <Icon name={isSpeaking ? 'volumeOff' : 'volume'} className="w-3 h-3" />
                          <span>{isSpeaking ? 'Stop Audio' : 'Listen'}</span>
                        </button>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 px-1">{safeText(msg.time)}</span>
                  </div>
                );
              })}
              {thinking && (
                <div className="flex items-start">
                  <div className="rounded-2xl rounded-bl-sm px-3.5 py-2 text-xs bg-white text-slate-500 border border-slate-200/80">
                    Thinking...
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="px-2.5 py-2 bg-white border-t border-slate-100 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollChips('left')}
                className="p-1 rounded-full hover:bg-slate-100 text-slate-500 shrink-0 cursor-pointer"
              >
                <Icon name="chevronLeft" className="w-3.5 h-3.5" />
              </button>
              <div
                ref={chipsContainerRef}
                className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
              >
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="shrink-0 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-orange-700 border border-slate-200/80 text-[11px] font-bold cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => scrollChips('right')}
                className="p-1 rounded-full hover:bg-slate-100 text-slate-500 shrink-0 cursor-pointer"
              >
                <Icon name="chevronRight" className="w-3.5 h-3.5" />
              </button>
            </div>

            {voiceError && (
              <div className="px-3 py-1.5 bg-amber-50 border-t border-amber-200 text-[10.5px] font-semibold text-amber-800">
                {voiceError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(inputText);
              }}
              className="p-2.5 bg-white border-t border-slate-200/80 flex items-center gap-1.5"
            >
              <input
                type="text"
                value={isListening && interimSpeech ? interimSpeech : inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={isListening ? 'Listening... speak now' : 'Ask about reports or click Mic...'}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                aria-label={isListening ? 'Stop voice input' : 'Ask by voice'}
                onClick={toggleVoiceMic}
                className={`p-2 rounded-xl border cursor-pointer shrink-0 ${
                  isListening
                    ? 'border-rose-300 bg-rose-600 text-white animate-pulse'
                    : 'border-slate-200 bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700'
                }`}
              >
                <Icon name="mic" className="w-4 h-4" />
              </button>
              <button
                type="submit"
                disabled={thinking || !inputText.trim()}
                style={{
                  background:
                    'linear-gradient(135deg, var(--tf-primary, #4f46e5), var(--tf-secondary, #0d9488))'
                }}
                className="p-2 rounded-xl hover:opacity-95 disabled:opacity-40 text-white cursor-pointer shrink-0"
              >
                <Icon name="send" className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {showAboveBubble && (
          <div
            onClick={() => {
              updateOpenState(true);
              setPeriodicPrompt(false);
            }}
            style={{ borderColor: 'var(--tf-primary-border, #c7d2fe)' }}
            className="relative bg-white text-slate-900 rounded-2xl px-4 py-2 shadow-xl border text-xs font-extrabold whitespace-nowrap cursor-pointer"
          >
            <span>{aboveBubbleText}</span>
            <span
              aria-hidden="true"
              style={{ borderColor: 'var(--tf-primary-border, #c7d2fe)' }}
              className="w-3 h-3 bg-white border-r border-b rotate-45 absolute -bottom-1.5 right-6"
            />
          </div>
        )}

        <button
          type="button"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onClick={() => {
            updateOpenState(!isOpen);
            setPeriodicPrompt(false);
          }}
          aria-label="Toggle Nexora AI Assistant"
          className="relative focus:outline-none cursor-pointer"
        >
          <NexoraRobotAvatar thinking={thinking} smiling={hovered} size="md" botSize={botSize} />
          <span
            aria-hidden="true"
            style={{ backgroundColor: 'var(--tf-secondary, #0d9488)' }}
            className="w-3.5 h-3.5 rounded-full border-2 border-white absolute top-0.5 right-0.5 shadow-xs"
          />
        </button>
      </div>
    );
  } catch {
    return null;
  }
}

// ============================================================================
// 14B. NOTIFICATIONS SCREEN & ACTIVITY LOG SCREEN
// ============================================================================
function NotificationActionControls({
  notification,
  linkedTask,
  linkedEmergency,
  isAdminOrTL,
  compact = false,
  onApproveEmergency,
  onRescheduleEmergency,
  onApproveTaskFromNotif,
  onRescheduleTaskFromNotif,
  onCloseTaskFromNotif,
  onOpenTaskDrawer,
  onMarkRead,
  onClosePanel
}) {
  const [rescheduleMode, setRescheduleMode] = useState(null);

  const isEmgApproval =
    (notification.type === 'emergency_approval' ||
      safeText(notification.title).toLowerCase().includes('emergency task approval')) &&
    !notification.resolved &&
    isAdminOrTL;

  const isTaskSolutionNotif =
    notification.type === 'task_solution' ||
    safeText(notification.title).toLowerCase().includes('solution provided');
  const isTaskSolution = isTaskSolutionNotif && !notification.resolved && isAdminOrTL;
  const taskReviewState = notification.reviewStatus || linkedTask?.approvalStatus;
  const isRescheduled = taskReviewState === 'Rescheduled';
  const isClosed = linkedTask?.status === 'Close';

  const canReviewSubmittedTask =
    isTaskSolution && !isClosed && !isRescheduled;
  const isTaskRef = safeText(notification.refId).startsWith('TSK-');

  const btnSize = compact ? 'px-2.5 py-1 rounded-lg text-[11px]' : 'px-3.5 py-1.5 rounded-xl text-xs';

  return (
    <div className="space-y-2 w-full" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1.5">
        {isEmgApproval && (
          <>
            <button
              type="button"
              onClick={() => {
                setRescheduleMode(null);
                onApproveEmergency?.(notification.refId);
              }}
              className={`${btnSize} bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer`}
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() =>
                setRescheduleMode((prev) => (prev === 'emergency' ? null : 'emergency'))
              }
              className={`${btnSize} bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer`}
            >
              Reschedule
            </button>
          </>
        )}

        {canReviewSubmittedTask && (
          <>
            <button
              type="button"
              onClick={() => {
                setRescheduleMode(null);
                onCloseTaskFromNotif?.(notification.refId, 'Close');
              }}
              className={`${btnSize} bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer`}
            >
              Close Task
            </button>
            <button
              type="button"
              onClick={() =>
                setRescheduleMode((prev) => (prev === 'task' ? null : 'task'))
              }
              className={`${btnSize} bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer`}
            >
              Reschedule
            </button>
          </>
        )}

        {!canReviewSubmittedTask && isTaskRef && onOpenTaskDrawer && (
          <button
            type="button"
            onClick={() => {
              onMarkRead?.(notification.id);
              onClosePanel?.();
              onOpenTaskDrawer?.(notification.refId);
            }}
            className={`${btnSize} bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 font-bold cursor-pointer`}
          >
            Inspect Task
          </button>
        )}

        {!canReviewSubmittedTask && !notification.read && onMarkRead && (
          <button
            type="button"
            onClick={() => onMarkRead?.(notification.id)}
            className={`${btnSize} border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-bold cursor-pointer`}
          >
            Mark Read
          </button>
        )}
      </div>

      {rescheduleMode === 'task' && canReviewSubmittedTask && (
        <RescheduleTimeBox
          compact={compact}
          currentDeadline={linkedTask?.expectedTime}
          onConfirm={(hhmm) => {
            setRescheduleMode(null);
            onRescheduleTaskFromNotif?.(notification.refId, hhmm, notification.id);
          }}
          onCancel={() => setRescheduleMode(null)}
        />
      )}

      {rescheduleMode === 'emergency' && isEmgApproval && (
        <RescheduleTimeBox
          compact={compact}
          currentDeadline={linkedEmergency?.endTime}
          onConfirm={(hhmm) => {
            setRescheduleMode(null);
            onRescheduleEmergency?.(notification.refId, hhmm, notification.id);
          }}
          onCancel={() => setRescheduleMode(null)}
        />
      )}
    </div>
  );
}

function NotificationsScreenView({
  currentUser,
  notifications = [],
  tasks = [],
  emergencyTasks = [],
  selectedNotificationId = null,
  selectedNotificationNonce = 0,
  onClearSelectedNotification,
  onMarkRead,
  onMarkAllRead,
  onApproveEmergency,
  onRescheduleEmergency,
  onApproveTaskFromNotif,
  onRescheduleTaskFromNotif,
  onCloseTaskFromNotif,
  onOpenTaskDrawer
}) {
  const safeList = Array.isArray(notifications) ? notifications : [];
  const safeTasks = Array.isArray(tasks) ? tasks : [];
  const safeEmergency = Array.isArray(emergencyTasks) ? emergencyTasks : [];
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [search, setSearch] = useState('');
  const itemRefs = useRef({});

  useEffect(() => {
    if (!selectedNotificationId) return undefined;
    setFilterStatus('ALL');
    setFilterType('ALL');
    setSearch('');
    const timer = window.setTimeout(() => {
      const targetEl = itemRefs.current[selectedNotificationId];
      if (targetEl && typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [selectedNotificationId, selectedNotificationNonce]);

  const selectedNotification = selectedNotificationId
    ? safeList.find((item) => item.id === selectedNotificationId) || null
    : null;

  const isAdminOrTL =
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'Manager' ||
    currentUser?.role === 'Team Leader';

  const filteredNotifs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeList.filter((n) => {
      if (filterStatus === 'UNREAD' && n.read) return false;
      if (filterStatus === 'READ' && !n.read) return false;
      if (filterStatus === 'ACTIONABLE' && n.resolved) return false;
      if (filterType !== 'ALL' && n.type !== filterType) return false;
      if (
        q &&
        !safeText(n.title).toLowerCase().includes(q) &&
        !safeText(n.message).toLowerCase().includes(q) &&
        !safeText(n.refId).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeList, filterStatus, filterType, search]);

  const unreadCount = safeList.filter((n) => !n.read).length;
  const pendingActionCount = safeList.filter((n) => !n.resolved).length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div style={{ backgroundColor: 'var(--tf-primary-soft)', color: 'var(--tf-primary)' }} className="p-2 rounded-xl">
            <Icon name="bell" className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">Notifications Center</h2>
            <p className="text-[11.5px] text-slate-500">
              View all task assignments, solution submissions, and emergency approval alerts in one place.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-[11.5px] font-extrabold">
            {unreadCount} Unread
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-[11.5px] font-extrabold">
            {pendingActionCount} Pending Action
          </span>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="px-3.5 py-1.5 rounded-xl tf-brand-btn text-white text-xs font-extrabold cursor-pointer shadow-2xs"
            >
              Mark All as Read
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notification title, ref ID, message..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
          >
            <option value="ALL">All Notifications ({safeList.length})</option>
            <option value="UNREAD">Unread Only ({unreadCount})</option>
            <option value="READ">Read Only</option>
            <option value="ACTIONABLE">Pending Approval / Closure</option>
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
          >
            <option value="ALL">All Categories</option>
            <option value="task_assigned">Task Assigned</option>
            <option value="task_solution">Solution Provided</option>
            <option value="emergency_approval">Emergency Approval</option>
            {currentUser?.role === 'Admin' && (
              <option value="password_change">Password Changes</option>
            )}
          </select>
        </div>
      </div>

      {selectedNotification && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold shrink-0">
              Selected Notification
            </span>
            <span className="text-xs font-extrabold text-indigo-900 truncate">
              {safeText(selectedNotification.title)}
            </span>
            {selectedNotification.refId && (
              <span className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 text-indigo-700 font-mono text-[10px] font-bold shrink-0">
                {safeText(selectedNotification.refId)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const targetEl = itemRefs.current[selectedNotification.id];
                if (targetEl && typeof targetEl.scrollIntoView === 'function') {
                  targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
            >
              Scroll to Item
            </button>
            {onClearSelectedNotification && (
              <button
                type="button"
                onClick={onClearSelectedNotification}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs divide-y divide-slate-100 overflow-hidden">
        {filteredNotifs.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            No notifications match the selected filters.
          </div>
        ) : (
          filteredNotifs.map((n) => {
            const linkedTask = safeTasks.find((t) => t.id === n.refId || t.code === n.refId);
            const linkedEmergency = safeEmergency.find((e) => e.id === n.refId || e.code === n.refId);
            const taskReviewState = n.reviewStatus || linkedTask?.approvalStatus || linkedEmergency?.approvalStatus;
            const addedTimeLabel = n.additionalTime || linkedTask?.additionalTime || linkedEmergency?.additionalTime;
            const isSelected = Boolean(selectedNotificationId && n.id === selectedNotificationId);

            return (
              <div
                key={n.id}
                ref={(el) => {
                  if (el) itemRefs.current[n.id] = el;
                  else delete itemRefs.current[n.id];
                }}
                data-notification-id={n.id}
                data-selected={isSelected ? 'true' : 'false'}
                className={`p-4 flex flex-col gap-2.5 transition ${
                  isSelected
                    ? 'border-l-4 border-l-indigo-600 bg-indigo-50 ring-2 ring-inset ring-indigo-500/40'
                    : !n.read
                    ? 'bg-indigo-50/35 hover:bg-indigo-50/50'
                    : 'hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      n.type === 'emergency_approval'
                        ? 'bg-rose-50 text-rose-600'
                        : n.type === 'task_solution'
                        ? 'bg-amber-50 text-amber-700'
                        : n.type === 'password_change'
                        ? 'bg-violet-50 text-violet-700'
                        : 'bg-indigo-50 text-indigo-600'
                    }`}
                  >
                    <Icon
                      name={
                        n.type === 'emergency_approval'
                          ? 'alert'
                          : n.type === 'password_change'
                          ? 'shield'
                          : 'bell'
                      }
                      className="w-4 h-4"
                    />
                  </div>

                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isSelected && (
                        <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold">
                          Selected
                        </span>
                      )}
                      {!n.read && (
                        <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
                      )}
                      <span className="text-xs font-extrabold text-slate-900">{safeText(n.title)}</span>
                      {n.refId && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                          {safeText(n.refId)}
                        </span>
                      )}
                      {n.type === 'password_change' && n.actionType && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                            n.actionType === 'Password Reset'
                              ? 'bg-violet-50 text-violet-700 border-violet-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}
                        >
                          {safeText(n.actionType)}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">• {safeText(n.time)}</span>
                      {taskReviewState === 'Approved' && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                          Approved
                        </span>
                      )}
                      {taskReviewState === 'Rescheduled' && (
                        <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold">
                          Rescheduled{addedTimeLabel ? ` (+${addedTimeLabel})` : ''}
                        </span>
                      )}
                      {n.resolved && taskReviewState !== 'Rescheduled' && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                          {linkedTask?.status === 'Close' ? 'Closed' : 'Resolved'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{safeText(n.message)}</p>
                  </div>
                </div>

                <div className="pl-12">
                  <NotificationActionControls
                    notification={n}
                    linkedTask={linkedTask}
                    linkedEmergency={linkedEmergency}
                    isAdminOrTL={isAdminOrTL}
                    onApproveEmergency={onApproveEmergency}
                    onRescheduleEmergency={onRescheduleEmergency}
                    onApproveTaskFromNotif={onApproveTaskFromNotif}
                    onRescheduleTaskFromNotif={onRescheduleTaskFromNotif}
                    onCloseTaskFromNotif={onCloseTaskFromNotif}
                    onOpenTaskDrawer={onOpenTaskDrawer}
                    onMarkRead={onMarkRead}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function ActivityLogView({ currentUser, activityLogs = [], onClearLogs }) {
  const safeLogs = Array.isArray(activityLogs) ? activityLogs : [];
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('ALL');

  const isAdmin = currentUser?.role === 'Admin';
  const isAdminOrTL =
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'Manager' ||
    currentUser?.role === 'Team Leader';

  const scopedLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return safeLogs.filter((log) => {
      if (!isAdminOrTL) {
        const isMine =
          safeText(log.actorName).toLowerCase() === safeText(currentUser?.fullName).toLowerCase() ||
          safeText(log.details).toLowerCase().includes(safeText(currentUser?.fullName).toLowerCase());
        if (!isMine) return false;
      }
      if (moduleFilter !== 'ALL' && log.module !== moduleFilter) return false;
      if (
        q &&
        !safeText(log.action).toLowerCase().includes(q) &&
        !safeText(log.details).toLowerCase().includes(q) &&
        !safeText(log.actorName).toLowerCase().includes(q) &&
        !safeText(log.refId).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [safeLogs, isAdminOrTL, currentUser, moduleFilter, search]);

  const moduleOptions = useMemo(() => {
    const set = new Set(['Tasks', 'Emergency Tasks', 'Projects', 'Clients', 'Company Setup', 'Users', 'System']);
    safeLogs.forEach((l) => {
      if (l.module) set.add(l.module);
    });
    return Array.from(set);
  }, [safeLogs]);

  const actionBadgeClass = (act) => {
    const lower = safeText(act).toLowerCase();
    if (lower.includes('delete')) {
      return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    if (lower.includes('reschedule')) {
      return 'bg-sky-50 text-sky-700 border-sky-200';
    }
    if (lower.includes('close') || lower.includes('approve') || lower.includes('completed') || lower.includes('restore')) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (lower.includes('solution') || lower.includes('emergency')) {
      return 'bg-amber-50 text-amber-800 border-amber-200';
    }
    return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div style={{ backgroundColor: 'var(--tf-primary-soft)', color: 'var(--tf-primary)' }} className="p-2 rounded-xl">
            <Icon name="activity" className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base sm:text-[17px] font-extrabold text-slate-900">Activity Log &amp; Audit Trail</h2>
            <p className="text-[11.5px] text-slate-500">
              Chronological audit trail of task transitions, approvals, project updates, and master changes.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[11.5px] font-extrabold">
            {scopedLogs.length} Events
          </span>
          {isAdmin && safeLogs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-xs font-bold cursor-pointer"
            >
              Clear Log
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Icon name="search" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, action, ref ID, details..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs"
          />
        </div>

        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold bg-white"
        >
          <option value="ALL">All Modules</option>
          {moduleOptions.map((mod) => (
            <option key={mod} value={mod}>
              {mod}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left text-[11.5px]">
          <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-100">
            <tr>
              <th className="px-4 py-3 whitespace-nowrap">Timestamp</th>
              <th className="px-4 py-3 whitespace-nowrap">Module</th>
              <th className="px-4 py-3 whitespace-nowrap">Action</th>
              <th className="px-4 py-3 whitespace-nowrap">Ref ID</th>
              <th className="px-4 py-3">Activity Details</th>
              <th className="px-4 py-3 whitespace-nowrap">Performed By</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {scopedLogs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No activity logs recorded for the selected filters.
                </td>
              </tr>
            ) : (
              scopedLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-[10.5px] font-semibold text-slate-500 whitespace-nowrap">
                    {safeText(log.timestamp)}
                  </td>
                  <td className="px-4 py-3 font-bold text-slate-800 whitespace-nowrap">
                    {safeText(log.module)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${actionBadgeClass(log.action)}`}>
                      {safeText(log.action)}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-indigo-600 whitespace-nowrap">
                    {safeText(log.refId, '—')}
                  </td>
                  <td className="px-4 py-3 text-slate-700 leading-relaxed">
                    {safeText(log.details)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-bold text-slate-900">{safeText(log.actorName)}</div>
                    <div className="text-[10px] font-semibold text-slate-400">{safeText(log.actorRole)}</div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// 15. MAIN APPLICATION SHELL
// ============================================================================
export default function App() {
  const [company, setCompany] = useState(() =>
    loadPersistentState(STORAGE_KEYS.COMPANY, DEFAULT_COMPANY)
  );
  const [departments, setDepartments] = useState(() =>
    loadPersistentState(STORAGE_KEYS.DEPARTMENTS, DEFAULT_DEPARTMENTS)
  );
  const [domains, setDomains] = useState(() => loadPersistentState(STORAGE_KEYS.DOMAINS, DEFAULT_DOMAINS));
  const [clients, setClients] = useState(() => loadPersistentState(STORAGE_KEYS.CLIENTS, DEFAULT_CLIENTS));
  const [employees, setEmployees] = useState(() => {
    const loaded = loadPersistentState(STORAGE_KEYS.EMPLOYEES, DEFAULT_EMPLOYEES);
    const list = Array.isArray(loaded) ? loaded : DEFAULT_EMPLOYEES;
    let nextList = list;
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_emp_role_sync_v7')) {
      const designationByEmp = {
        EMPC002: 'Manager',
        EMPC004: 'Team Leader',
        EMPC014: 'Team Leader'
      };
      nextList = nextList.map((emp) =>
        designationByEmp[emp?.id] ? { ...emp, designation: designationByEmp[emp.id] } : emp
      );
      window.localStorage.setItem('tf_emp_role_sync_v7', '1');
    }
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_emp_remove_manikandan_v8')) {
      nextList = nextList.filter(
        (emp) => emp?.id !== 'EMPC015' && safeText(emp?.name).trim().toLowerCase() !== 'manikandan'
      );
      window.localStorage.setItem('tf_emp_remove_manikandan_v8', '1');
    }
    return nextList;
  });
  const [projects, setProjects] = useState(() => loadPersistentState(STORAGE_KEYS.PROJECTS, DEFAULT_PROJECTS));
  const [tasks, setTasks] = useState(() => {
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_clear_tasks_v9')) {
      window.localStorage.setItem('tf_clear_tasks_v9', '1');
      window.localStorage.removeItem(STORAGE_KEYS.TASKS);
      return [];
    }
    const loaded = loadPersistentState(STORAGE_KEYS.TASKS, DEFAULT_TASKS);
    return (Array.isArray(loaded) ? loaded : []).map((t) =>
      t?.approvalStatus === 'Rejected' ? { ...t, approvalStatus: 'Rescheduled' } : t
    );
  });
  const [emergencyTasks, setEmergencyTasks] = useState(() => {
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_clear_emergency_v10')) {
      window.localStorage.setItem('tf_clear_emergency_v10', '1');
      window.localStorage.removeItem(STORAGE_KEYS.EMERGENCY_TASKS);
      return [];
    }
    const loaded = loadPersistentState(STORAGE_KEYS.EMERGENCY_TASKS, DEFAULT_EMERGENCY_TASKS);
    return (Array.isArray(loaded) ? loaded : []).map((e) =>
      e?.approvalStatus === 'Rejected' ? { ...e, approvalStatus: 'Rescheduled' } : e
    );
  });
  const [users, setUsers] = useState(() => {
    const loaded = loadPersistentState(STORAGE_KEYS.USERS, DEFAULT_USERS);
    const validList = Array.isArray(loaded) && loaded.length > 0 ? loaded : DEFAULT_USERS;
    let migrated = validList.map((u) => migrateUserWithoutPlaintext(u));
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_user_role_sync_v7')) {
      const roleByUserOrEmp = {
        USER002: 'Manager',
        EMPC002: 'Manager',
        USER004: 'Team Leader',
        EMPC004: 'Team Leader',
        USER0014: 'Team Leader',
        EMPC014: 'Team Leader'
      };
      migrated = migrated.map((u) => {
        const targetRole = roleByUserOrEmp[u?.id] || roleByUserOrEmp[u?.employeeId];
        return targetRole ? { ...u, role: targetRole, permissions: buildRolePermissions(targetRole) } : u;
      });
      window.localStorage.setItem('tf_user_role_sync_v7', '1');
    }
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_user_remove_manikandan_v8')) {
      migrated = migrated.filter(
        (u) =>
          u?.id !== 'USER015' &&
          u?.employeeId !== 'EMPC015' &&
          safeText(u?.fullName).trim().toLowerCase() !== 'manikandan'
      );
      window.localStorage.setItem('tf_user_remove_manikandan_v8', '1');
    }
    return migrated;
  });

  const safeUsersDirectory = useMemo(
    () => (Array.isArray(users) ? users : []).map((u) => stripUserAuthSecrets(u)),
    [users]
  );
  const [serials, setSerials] = useState(() => {
    const loaded = loadPersistentState(STORAGE_KEYS.SERIALS, DEFAULT_SERIALS);
    let nextSerials = loaded || DEFAULT_SERIALS;
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_clear_task_serial_v9')) {
      window.localStorage.setItem('tf_clear_task_serial_v9', '1');
      nextSerials = { ...nextSerials, taskNext: 101 };
    }
    if (typeof window !== 'undefined' && !window.localStorage.getItem('tf_clear_emergency_serial_v10')) {
      window.localStorage.setItem('tf_clear_emergency_serial_v10', '1');
      nextSerials = { ...nextSerials, emergencyNext: 101 };
    }
    return nextSerials;
  });
  const [notifications, setNotifications] = useState(() =>
    loadPersistentState(STORAGE_KEYS.NOTIFICATIONS, DEFAULT_NOTIFICATIONS).map((n) => ({
      ...n,
      reviewStatus: n?.reviewStatus === 'Rejected' ? 'Rescheduled' : n?.reviewStatus,
      title: safeText(n?.title).replace(/Task Rejected/gi, 'Task Rescheduled'),
      message: safeText(n?.message).replace(/rejected the submitted solution/gi, 'rescheduled the submitted solution')
    }))
  );
  const [activityLogs, setActivityLogs] = useState(() =>
    loadPersistentState(STORAGE_KEYS.ACTIVITY_LOGS, DEFAULT_ACTIVITY_LOGS)
  );
  const [rescheduleLogs, setRescheduleLogs] = useState(() =>
    loadPersistentState(STORAGE_KEYS.RESCHEDULE_LOGS, [])
  );
  const [passwordChangeLogs, setPasswordChangeLogs] = useState(() =>
    loadPersistentState(STORAGE_KEYS.PASSWORD_CHANGE_LOGS, [])
  );

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const rawSession = window.localStorage.getItem(STORAGE_KEYS.AUTH_SESSION);
      if (!rawSession) return null;
      const parsedSession = JSON.parse(rawSession);
      const savedId = safeText(parsedSession?.userId).trim();
      const savedUsername = safeText(parsedSession?.username).trim().toLowerCase();
      if (!savedId && !savedUsername) return null;
      const matched = users.find(
        (u) =>
          u.status !== 'Inactive' &&
          ((savedId && u.id === savedId) ||
            (savedUsername && safeText(u.username).trim().toLowerCase() === savedUsername))
      );
      return matched ? stripUserAuthSecrets(matched) : null;
    } catch {
      return null;
    }
  });
  const [activeTab, setActiveTab] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEYS.ACTIVE_TAB) || 'dashboard';
    } catch {
      return 'dashboard';
    }
  });
  const [selectedTaskId, setSelectedTaskId] = useState(null);

  const [notifOpen, setNotifOpen] = useState(false);
  const [selectedNotifId, setSelectedNotifId] = useState(null);
  const [selectedNotifNonce, setSelectedNotifNonce] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [changePassOpen, setChangePassOpen] = useState(false);
  const [cpCurrent, setCpCurrent] = useState('');
  const [cpNew, setCpNew] = useState('');
  const [cpConfirm, setCpConfirm] = useState('');
  const [cpError, setCpError] = useState('');
  const [cpSuccess, setCpSuccess] = useState('');
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const initialPrefs = useMemo(() => {
    try {
      const raw = window.localStorage.getItem('tf_workspace_prefs_v4');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }, []);
  const [darkMode, setDarkMode] = useState(() => Boolean(initialPrefs?.darkMode));
  const [lang, setLang] = useState(() => (initialPrefs?.lang === 'TA' ? 'TA' : 'EN'));
  const [paletteId, setPaletteId] = useState(() =>
    COLOR_PALETTES.some((p) => p.id === initialPrefs?.paletteId)
      ? initialPrefs.paletteId
      : COLOR_PALETTES[0].id
  );
  const [aiEnabled, setAiEnabled] = useState(() =>
    typeof initialPrefs?.aiEnabled === 'boolean' ? initialPrefs.aiEnabled : true
  );
  const [botScale, setBotScale] = useState(() => {
    try {
      const saved = window.localStorage.getItem('tf_bot_scale_v4');
      const parsed = parseFloat(saved || '');
      return !Number.isNaN(parsed) && parsed >= 0.6 && parsed <= 1.4 ? parsed : 1.0;
    } catch {
      return 1.0;
    }
  });
  const [notificationsEnabled, setNotificationsEnabled] = useState(() =>
    typeof initialPrefs?.notificationsEnabled === 'boolean' ? initialPrefs.notificationsEnabled : true
  );
  const [showDayAndDate, setShowDayAndDate] = useState(() =>
    typeof initialPrefs?.showDayAndDate === 'boolean' ? initialPrefs.showDayAndDate : true
  );
  const [backupBanner, setBackupBanner] = useState('');

  const shellRef = useRef(null);
  const mainScrollRef = useRef(null);
  const notifRef = useRef(null);
  const paletteRef = useRef(null);
  const aiRef = useRef(null);
  const restoreInputRef = useRef(null);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      if (currentUser) {
        window.localStorage.setItem(STORAGE_KEYS.ACTIVE_TAB, activeTab);
      }
    } catch {}
  }, [currentUser, activeTab]);

  useEffect(() => {
    if (!currentUser) return;
    const latest = users.find((u) => u.id === currentUser.id);
    if (!latest || latest.status === 'Inactive') {
      try {
        window.localStorage.removeItem(STORAGE_KEYS.AUTH_SESSION);
        window.localStorage.removeItem(STORAGE_KEYS.ACTIVE_TAB);
        window.localStorage.removeItem(STORAGE_KEYS.ACTIVE_REPORT);
      } catch {}
      setCurrentUser(null);
      setActiveTab('dashboard');
      return;
    }
    const perms = latest.permissions || buildRolePermissions(latest.role);
    const isElevated = latest.role === 'Admin' || latest.role === 'Manager' || latest.role === 'Team Leader';
    const checkView = (key, fallback) =>
      perms && perms[key] && typeof perms[key].view === 'boolean' ? perms[key].view : fallback;
    const allowedTabs = [
      checkView('dashboard', true) ? 'dashboard' : null,
      checkView('company', isElevated) ? 'company' : null,
      checkView('clients', true) ? 'clients' : null,
      checkView('projects', true) ? 'projects' : null,
      checkView('tasks', true) ? 'tasks' : null,
      checkView('emergency', true) ? 'emergency' : null,
      checkView('notifications', true) ? 'notifications' : null,
      checkView('activity_log', true) ? 'activity_log' : null,
      checkView('reports', true) ? 'reports' : null,
      checkView('users', isElevated) ? 'users' : null
    ].filter(Boolean);
    if (allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0] || 'dashboard');
    }
  }, [users, currentUser, activeTab]);

  useEffect(() => {
    try {
      window.localStorage.setItem('tf_bot_scale_v4', String(botScale));
    } catch {}
  }, [botScale]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'tf_workspace_prefs_v4',
        JSON.stringify({
          darkMode,
          lang,
          paletteId,
          aiEnabled,
          notificationsEnabled,
          showDayAndDate
        })
      );
    } catch {}
  }, [darkMode, lang, paletteId, aiEnabled, notificationsEnabled, showDayAndDate]);

  useEffect(() => {
    const isDarkActive = Boolean(currentUser && darkMode);
    document.documentElement.classList.toggle('dark', isDarkActive);
    document.body.style.backgroundColor = isDarkActive ? '#020617' : '';
    document.body.style.color = isDarkActive ? '#f1f5f9' : '';
    return () => {
      document.documentElement.classList.remove('dark');
      document.body.style.backgroundColor = '';
      document.body.style.color = '';
    };
  }, [darkMode, currentUser]);

  useEffect(() => {
    const activePalette = COLOR_PALETTES.find((p) => p.id === paletteId) || COLOR_PALETTES[0];
    const targets = [document.documentElement, shellRef.current].filter(Boolean);
    targets.forEach((el) => {
      el.style.setProperty('--tf-primary', activePalette.primary);
      el.style.setProperty('--tf-secondary', activePalette.secondary);
      el.style.setProperty('--tf-primary-soft', activePalette.soft);
      el.style.setProperty('--tf-primary-border', activePalette.border);
    });
  }, [paletteId, currentUser]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (notifOpen && notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
      if (paletteOpen && paletteRef.current && !paletteRef.current.contains(event.target)) {
        setPaletteOpen(false);
      }
      if (aiChatOpen && aiRef.current && !aiRef.current.contains(event.target)) {
        setAiChatOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [notifOpen, paletteOpen, aiChatOpen]);

  useEffect(() => savePersistentState(STORAGE_KEYS.COMPANY, company), [company]);
  useEffect(() => savePersistentState(STORAGE_KEYS.DEPARTMENTS, departments), [departments]);
  useEffect(() => savePersistentState(STORAGE_KEYS.DOMAINS, domains), [domains]);
  useEffect(() => savePersistentState(STORAGE_KEYS.CLIENTS, clients), [clients]);
  useEffect(() => savePersistentState(STORAGE_KEYS.EMPLOYEES, employees), [employees]);
  useEffect(() => savePersistentState(STORAGE_KEYS.PROJECTS, projects), [projects]);
  useEffect(() => savePersistentState(STORAGE_KEYS.TASKS, tasks), [tasks]);
  useEffect(() => savePersistentState(STORAGE_KEYS.EMERGENCY_TASKS, emergencyTasks), [emergencyTasks]);
  useEffect(() => savePersistentState(STORAGE_KEYS.USERS, users), [users]);
  useEffect(() => savePersistentState(STORAGE_KEYS.SERIALS, serials), [serials]);
  useEffect(() => savePersistentState(STORAGE_KEYS.NOTIFICATIONS, notifications), [notifications]);
  useEffect(() => savePersistentState(STORAGE_KEYS.ACTIVITY_LOGS, activityLogs), [activityLogs]);
  useEffect(() => savePersistentState(STORAGE_KEYS.RESCHEDULE_LOGS, rescheduleLogs), [rescheduleLogs]);
  useEffect(
    () => savePersistentState(STORAGE_KEYS.PASSWORD_CHANGE_LOGS, passwordChangeLogs),
    [passwordChangeLogs]
  );

  const safeNotifications = Array.isArray(notifications) ? notifications : [];

  const subordinateIds = useMemo(() => {
    if (!currentUser || currentUser.role !== 'Manager') return new Set();
    return new Set(
      (Array.isArray(employees) ? employees : [])
        .filter(
          (e) =>
            e.managerId === currentUser.employeeId ||
            safeText(e.managerName).toLowerCase() === safeText(currentUser.fullName).toLowerCase()
        )
        .map((e) => e.id)
    );
  }, [employees, currentUser]);

  const myNotifications = useMemo(() => {
    if (!currentUser || !notificationsEnabled) return [];
    if (currentUser.role === 'Admin') return safeNotifications;
    const nonAdminNotifications = safeNotifications.filter(
      (n) => !n.adminOnly && n.targetRole !== 'Admin' && n.type !== 'password_change'
    );
    if (currentUser.role === 'Manager') {
      return nonAdminNotifications.filter(
        (n) =>
          (n.targetRole === 'Manager' &&
            (!n.targetEmployeeId || n.targetEmployeeId === currentUser.employeeId)) ||
          (n.targetRole === 'Team Leader' &&
            (!n.targetEmployeeId ||
              n.targetEmployeeId === currentUser.employeeId ||
              n.targetManagerId === currentUser.employeeId ||
              subordinateIds.has(n.targetEmployeeId))) ||
          (n.targetRole === 'Employee' && n.targetEmployeeId === currentUser.employeeId)
      );
    }
    if (currentUser.role === 'Team Leader') {
      return nonAdminNotifications.filter(
        (n) =>
          n.targetRole === 'Team Leader' &&
          (!n.targetEmployeeId || n.targetEmployeeId === currentUser.employeeId)
      );
    }
    return nonAdminNotifications.filter(
      (n) => n.targetRole === 'Employee' && n.targetEmployeeId === currentUser.employeeId
    );
  }, [safeNotifications, currentUser, notificationsEnabled, subordinateIds]);

  const unreadCount = useMemo(() => myNotifications.filter((n) => !n.read).length, [myNotifications]);

  const selectedTask = useMemo(
    () => (Array.isArray(tasks) ? tasks : []).find((t) => t.id === selectedTaskId) || null,
    [tasks, selectedTaskId]
  );

  const selectedTaskProject = useMemo(
    () =>
      selectedTask && Array.isArray(projects)
        ? projects.find((p) => p.id === selectedTask.projectId) || null
        : null,
    [selectedTask, projects]
  );

  const recordActivity = (module, action, refId, details) => {
    setActivityLogs((prev) => [
      {
        id: `ACT-${Date.now()}-${Math.floor(Math.random() * 100)}`,
        module,
        action,
        refId: safeText(refId, '—'),
        actorName: safeText(currentUser?.fullName || currentUser?.username, 'System'),
        actorRole: safeText(currentUser?.role, 'User'),
        details: safeText(details),
        timestamp: `Today, ${formatClockNow()}`
      },
      ...(Array.isArray(prev) ? prev : [])
    ]);
  };

  const recordPasswordChangeAudit = ({ targetUser, actionType = 'Password Changed' }) => {
    if (!targetUser) return;
    const now = new Date();
    const timestampMs = now.getTime();
    const dateStr = now.toLocaleDateString('en-CA');
    const timeStr = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
    const empList = Array.isArray(employees) ? employees : [];
    const linkedEmp =
      empList.find(
        (e) =>
          (targetUser.employeeId && (e.id === targetUser.employeeId || e.code === targetUser.employeeId)) ||
          (targetUser.fullName &&
            safeText(e.name).trim().toLowerCase() === safeText(targetUser.fullName).trim().toLowerCase())
      ) || null;
    const employeeName = safeText(linkedEmp?.name || targetUser.fullName || targetUser.username, 'User');
    const userId = safeText(targetUser.username || targetUser.id);
    const department =
      safeText(linkedEmp?.department) || (targetUser.role === 'Admin' ? 'Administration' : 'General');
    const normalizedAction = actionType === 'Password Reset' ? 'Password Reset' : 'Password Changed';

    const auditEntry = {
      id: `PWD-${timestampMs}-${Math.floor(Math.random() * 1000)}`,
      employeeName,
      userId,
      accountId: safeText(targetUser.id),
      department,
      date: dateStr,
      time: timeStr,
      timestampMs,
      actionType: normalizedAction,
      currentPasswordStatus: targetUser.status !== 'Inactive' ? 'Active' : 'Inactive',
      status: 'Success'
    };

    setPasswordChangeLogs((prev) => [auditEntry, ...(Array.isArray(prev) ? prev : [])]);
    if (targetUser.id || userId) {
      setUsers((prev) =>
        (Array.isArray(prev) ? prev : []).map((u) =>
          (targetUser.id && u.id === targetUser.id) ||
          safeText(u.username).trim().toLowerCase() === userId.toLowerCase()
            ? {
                ...u,
                hasActivePassword: u.status !== 'Inactive' && Boolean(u.passwordHash),
                lastPasswordChangedDate: dateStr,
                lastPasswordChangedTime: timeStr,
                lastPasswordChangedAt: timestampMs
              }
            : u
        )
      );
    }
    setNotifications((prev) => [
      {
        id: `NTF-PWD-${timestampMs}-${Math.floor(Math.random() * 1000)}`,
        type: 'password_change',
        refId: userId,
        targetRole: 'Admin',
        adminOnly: true,
        targetEmployeeId: '',
        targetManagerId: '',
        employeeName,
        userId,
        department,
        actionType: normalizedAction,
        eventDate: dateStr,
        eventTime: timeStr,
        title: `${normalizedAction}: ${employeeName} (${userId})`,
        message: `${employeeName} (User ID: ${userId}${department ? `, ${department}` : ''}) completed ${normalizedAction} on ${dateStr} at ${timeStr}.`,
        time: `${dateStr} • ${timeStr}`,
        read: false,
        resolved: true
      },
      ...(Array.isArray(prev) ? prev : [])
    ]);
    recordActivity(
      'Users',
      normalizedAction,
      userId,
      `${normalizedAction} completed for ${employeeName} (${userId}) on ${dateStr} at ${timeStr}.`
    );

    // Record sanitized audit log on backend as well (never transmits passwords, hashes, or OTPs)
    fetch('/api/auth/password-audit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': safeText(currentUser?.role || targetUser?.role, 'User')
      },
      body: JSON.stringify({
        userId,
        employeeName,
        department,
        actionType: normalizedAction,
        status: 'Success',
        currentPasswordStatus: targetUser.status !== 'Inactive' ? 'Active' : 'Inactive',
        date: dateStr,
        time: timeStr,
        timestampMs
      })
    }).catch(() => {});
  };

  const handleSelfPasswordChange = (e) => {
    e.preventDefault();
    setCpError('');
    setCpSuccess('');
    if (!currentUser) return;

    const latestUser =
      (Array.isArray(users) ? users : []).find((u) => u.id === currentUser.id) || currentUser;

    if (!verifyUserPassword(latestUser, cpCurrent)) {
      setCpError('Current password is incorrect.');
      return;
    }
    if (cpNew.trim().length < 4) {
      setCpError('New password must be at least 4 characters.');
      return;
    }
    if (cpNew === cpCurrent) {
      setCpError('New password must be different from your current password.');
      return;
    }
    if (cpNew !== cpConfirm) {
      setCpError('New password and Confirm password do not match.');
      return;
    }

    const nextDigest = createPasswordDigest(cpNew);
    setUsers((prev) =>
      (Array.isArray(prev) ? prev : []).map((u) =>
        u.id === latestUser.id
          ? migrateUserWithoutPlaintext({ ...u, passwordHash: nextDigest, hasActivePassword: u.status !== 'Inactive' })
          : u
      )
    );
    setCurrentUser((prev) =>
      prev && prev.id === latestUser.id ? stripUserAuthSecrets({ ...prev, hasActivePassword: true }) : prev
    );
    recordPasswordChangeAudit({ targetUser: latestUser, actionType: 'Password Changed' });
    setCpCurrent('');
    setCpNew('');
    setCpConfirm('');
    setCpSuccess('Password updated successfully!');
    window.setTimeout(() => {
      setChangePassOpen(false);
      setCpSuccess('');
    }, 1100);
  };

  if (!currentUser) {
    return (
      <LoginScreen
        company={company}
        users={users}
        employees={employees}
        onResetPassword={(targetUserId, newPassword) => {
          const matchedTarget = (Array.isArray(users) ? users : []).find(
            (u) =>
              safeText(u.username).toLowerCase() === safeText(targetUserId).toLowerCase() ||
              safeText(u.id).toLowerCase() === safeText(targetUserId).toLowerCase()
          );
          const nextDigest = createPasswordDigest(newPassword);
          setUsers((prev) =>
            (Array.isArray(prev) ? prev : []).map((u) =>
              safeText(u.username).toLowerCase() === safeText(targetUserId).toLowerCase() ||
              safeText(u.id).toLowerCase() === safeText(targetUserId).toLowerCase()
                ? migrateUserWithoutPlaintext({
                    ...u,
                    passwordHash: nextDigest,
                    hasActivePassword: u.status !== 'Inactive'
                  })
                : u
            )
          );
          recordPasswordChangeAudit({
            targetUser: matchedTarget || { username: targetUserId, fullName: targetUserId, role: 'User' },
            actionType: 'Password Reset'
          });
        }}
        onLogin={(u) => {
          const safeLoggedIn = stripUserAuthSecrets(u);
          try {
            window.localStorage.setItem(
              STORAGE_KEYS.AUTH_SESSION,
              JSON.stringify({
                userId: safeLoggedIn.id,
                username: safeLoggedIn.username,
                loggedInAt: Date.now()
              })
            );
            window.localStorage.setItem(STORAGE_KEYS.ACTIVE_TAB, 'dashboard');
            window.localStorage.setItem(STORAGE_KEYS.ACTIVE_REPORT, 'hub');
          } catch {}
          setActiveTab('dashboard');
          setCurrentUser(safeLoggedIn);
          setActivityLogs((prev) => [
            {
              id: `ACT-${Date.now()}`,
              module: 'System',
              action: 'User Login',
              refId: safeText(u.id),
              actorName: safeText(u.fullName || u.username),
              actorRole: safeText(u.role),
              details: 'Logged into Nexora Task One Management System.',
              timestamp: `Today, ${formatClockNow()}`
            },
            ...(Array.isArray(prev) ? prev : [])
          ]);
        }}
      />
    );
  }

  const isAdminOrTL = currentUser.role === 'Admin' || currentUser.role === 'Manager' || currentUser.role === 'Team Leader';

  const nextClientCode = `${serials?.clientPrefix || 'CLT'}-${serials?.clientNext || 101}`;
  const nextEmployeeCode = `${serials?.employeePrefix || 'EMP'}-${serials?.employeeNext || 101}`;
  const nextProjectCode = `${serials?.projectPrefix || 'PRJ'}-${serials?.projectNext || 101}`;
  const nextTaskCode = `${serials?.taskPrefix || 'TSK'}-${serials?.taskNext || 101}`;
  const nextEmergencyCode = `${serials?.emergencyPrefix || 'EMG'}-${serials?.emergencyNext || 101}`;

  const handleTaskStatusChange = (taskId, nextStatus) => {
    const nowClock = formatClockNow();
    const nowMs = Date.now();
    const targetTask = (Array.isArray(tasks) ? tasks : []).find((t) => t.id === taskId);
    if (!targetTask) return;

    const patch = { status: nextStatus };

    if (nextStatus === 'Open') {
      patch.openedAt = nowClock;
      patch.openedTimestamp = nowMs;
      recordActivity('Tasks', 'Task Opened', targetTask.code, `Opened task "${safeText(targetTask.title)}".`);
    } else if (nextStatus === 'Processing') {
      recordActivity('Tasks', 'Started Processing', targetTask.code, `Started work on "${safeText(targetTask.title)}".`);
    } else if (nextStatus === 'Solution Provided') {
      const startMs = targetTask.openedTimestamp || nowMs - 30 * 60 * 1000;
      const elapsedMins = Math.max(1, Math.round((nowMs - startMs) / 60000));
      const workDone = minutesToHHMM(elapsedMins);
      patch.solutionProvidedAt = nowClock;
      patch.workDoneTime = workDone;
      patch.approvalStatus = 'Pending Approval';

      const proj = (Array.isArray(projects) ? projects : []).find((p) => p.id === targetTask.projectId);
      const tlEmp = (Array.isArray(employees) ? employees : []).find(
        (e) => e.id === (proj?.projectManagerId || 'EMP-101')
      );
      setNotifications((prev) => [
        {
          id: `NTF-${Date.now()}`,
          type: 'task_solution',
          refId: targetTask.id,
          targetRole: 'Team Leader',
          targetEmployeeId: proj?.projectManagerId || 'EMP-101',
          targetManagerId: tlEmp?.managerId || '',
          title: `Solution Provided (${safeText(targetTask.code)})`,
          message: `${safeText(targetTask.assigneeName)} provided solution for "${safeText(targetTask.title)}" (Expected: ${safeText(targetTask.expectedTime)} • Work Done: ${workDone}).`,
          time: nowClock,
          read: false,
          resolved: false
        },
        ...(Array.isArray(prev) ? prev : [])
      ]);
      recordActivity(
        'Tasks',
        'Solution Provided',
        targetTask.code,
        `Submitted solution for "${safeText(targetTask.title)}" (Work Done: ${workDone}).`
      );
    } else if (nextStatus === 'Close') {
      patch.closedAt = nowClock;
      patch.closedBy = safeText(currentUser?.fullName || currentUser?.username, 'Manager');
      setNotifications((prev) => [
        ...(Array.isArray(prev) ? prev : []).map((n) =>
          n.refId === targetTask.id ? { ...n, resolved: true, read: true } : n
        ),
        {
          id: `NTF-${Date.now() + 1}`,
          type: 'task_closed',
          refId: targetTask.id,
          targetRole: 'Employee',
          targetEmployeeId: targetTask.assigneeId,
          title: `Task Closed (${safeText(targetTask.code)})`,
          message: `${safeText(currentUser?.fullName || 'Manager')} closed "${safeText(targetTask.title)}".`,
          time: nowClock,
          read: false,
          resolved: true
        }
      ]);
      recordActivity('Tasks', 'Task Closed', targetTask.code, `Verified and closed "${safeText(targetTask.title)}".`);
    }

    setTasks((prev) =>
      (Array.isArray(prev) ? prev : []).map((t) => (t.id === taskId ? { ...t, ...patch } : t))
    );
  };

  const handleApproveSubmittedTask = (taskId, notifId) => {
    const nowClock = formatClockNow();
    const targetTask = (Array.isArray(tasks) ? tasks : []).find((t) => t.id === taskId || t.code === taskId);
    if (!targetTask) return;
    const reviewer = safeText(currentUser?.fullName || currentUser?.username, 'Manager');

    setTasks((prev) =>
      (Array.isArray(prev) ? prev : []).map((t) =>
        t.id === targetTask.id
          ? { ...t, approvalStatus: 'Approved', reviewedBy: reviewer, reviewedAt: nowClock }
          : t
      )
    );
    setNotifications((prev) => [
      ...(Array.isArray(prev) ? prev : []).map((n) =>
        n.id === notifId || (n.refId === targetTask.id && n.type === 'task_solution')
          ? { ...n, read: true, reviewStatus: 'Approved' }
          : n
      ),
      {
        id: `NTF-${Date.now()}`,
        type: 'task_reviewed',
        refId: targetTask.id,
        targetRole: 'Employee',
        targetEmployeeId: targetTask.assigneeId,
        title: `Task Approved (${safeText(targetTask.code)})`,
        message: `${reviewer} approved your submitted solution for "${safeText(targetTask.title)}".`,
        time: nowClock,
        read: false,
        resolved: true
      }
    ]);
    recordActivity('Tasks', 'Task Approved', targetTask.code, `Approved submitted task "${safeText(targetTask.title)}".`);
  };

  const handleRescheduleSubmittedTask = (taskId, additionalHHMM, notifId) => {
    const now = new Date();
    const nowClock = formatClockNow();
    const localDate = now.toLocaleDateString('en-CA');
    const rescheduledOn = formatExactDateTime(now);
    const targetTask = (Array.isArray(tasks) ? tasks : []).find((t) => t.id === taskId || t.code === taskId);
    if (!targetTask) return;
    const reviewer = safeText(currentUser?.fullName || currentUser?.username, 'Manager');
    const addedMins = durationToMinutes(additionalHHMM);
    const previousDeadline = safeText(targetTask.expectedTime, '0:00');
    const originalDeadline = safeText(targetTask.originalDeadline || previousDeadline, '0:00');
    const nextExpectedTime = minutesToHHMM(durationToMinutes(previousDeadline) + addedMins);
    const baseDeadlineMs =
      typeof targetTask.deadlineTimestamp === 'number'
        ? targetTask.deadlineTimestamp
        : now.getTime() + durationToMinutes(previousDeadline) * 60000;
    const previousDeadlineAt =
      safeText(targetTask.updatedDeadlineAt) || formatExactDateTime(new Date(baseDeadlineMs));
    const nextDeadlineMs = baseDeadlineMs + addedMins * 60000;
    const updatedDeadlineAt = formatExactDateTime(new Date(nextDeadlineMs));
    const attemptNumber = (targetTask.rescheduleCount || 0) + 1;
    const proj = (Array.isArray(projects) ? projects : []).find((p) => p.id === targetTask.projectId);

    const historyEntry = {
      id: `RSC-${Date.now()}`,
      taskId: targetTask.id,
      taskCode: safeText(targetTask.code),
      taskTitle: safeText(targetTask.title),
      employeeId: safeText(targetTask.assigneeId),
      employeeName: safeText(targetTask.assigneeName, '—'),
      projectId: safeText(targetTask.projectId),
      projectName: proj ? `${safeText(proj.code)} • ${safeText(proj.name)}` : safeText(targetTask.projectId, '—'),
      originalDeadline: previousDeadline,
      previousDeadlineAt,
      rescheduledDeadline: nextExpectedTime,
      updatedDeadlineAt,
      additionalTime: additionalHHMM,
      managerName: reviewer,
      rescheduledDate: localDate,
      rescheduledTime: nowClock,
      rescheduledOn,
      attemptNumber,
      attempt: attemptNumber,
      status: 'Rescheduled'
    };

    setTasks((prev) =>
      (Array.isArray(prev) ? prev : []).map((t) =>
        t.id === targetTask.id
          ? {
              ...t,
              status: 'Processing',
              originalDeadline,
              expectedTime: nextExpectedTime,
              deadlineTimestamp: nextDeadlineMs,
              updatedDeadlineAt,
              isRescheduled: true,
              approvalStatus: 'Rescheduled',
              additionalTime: additionalHHMM,
              rescheduledBy: reviewer,
              rescheduledAt: nowClock,
              rescheduledDate: localDate,
              rescheduledOn,
              rescheduleCount: attemptNumber,
              rescheduleHistory: [
                historyEntry,
                ...(Array.isArray(t.rescheduleHistory) ? t.rescheduleHistory : [])
              ]
            }
          : t
      )
    );
    setRescheduleLogs((prev) => [historyEntry, ...(Array.isArray(prev) ? prev : [])]);
    setNotifications((prev) => [
      ...(Array.isArray(prev) ? prev : []).map((n) =>
        n.id === notifId || (n.refId === targetTask.id && n.type === 'task_solution')
          ? { ...n, resolved: true, read: true, reviewStatus: 'Rescheduled', additionalTime: additionalHHMM }
          : n
      ),
      {
        id: `NTF-${Date.now()}`,
        type: 'task_reviewed',
        refId: targetTask.id,
        targetRole: 'Employee',
        targetEmployeeId: targetTask.assigneeId,
        title: `Task Rescheduled (${safeText(targetTask.code)})`,
        message: `${reviewer} rescheduled "${safeText(targetTask.title)}" on ${rescheduledOn} with +${additionalHHMM} additional time (Updated Deadline: ${updatedDeadlineAt} • ${nextExpectedTime}). Please continue and resubmit.`,
        time: nowClock,
        read: false,
        resolved: true
      }
    ]);
    recordActivity(
      'Tasks',
      'Task Rescheduled',
      targetTask.code,
      `Rescheduled "${safeText(targetTask.title)}" on ${rescheduledOn} with +${additionalHHMM} additional time (Updated Deadline: ${updatedDeadlineAt}).`
    );
  };

  const handleCreateTask = (data) => {
    const code = nextTaskCode;
    const hasAssignee = Boolean(data?.assigneeId);
    const newTask = {
      id: code,
      code,
      ...data,
      assigneeId: data?.assigneeId || '',
      assigneeName: safeText(data?.assigneeName, 'Unassigned'),
      createdBy: safeText(currentUser?.username || currentUser?.fullName || currentUser?.id),
      createdByName: safeText(currentUser?.fullName || currentUser?.username),
      createdDate: new Date().toLocaleDateString('en-CA'),
      openedAt: '',
      openedTimestamp: null,
      solutionProvidedAt: '',
      workDoneTime: '',
      status: hasAssignee ? 'Assigned' : 'Unassigned',
      checklist: [],
      attachments: [],
      comments: []
    };
    setTasks((prev) => [newTask, ...(Array.isArray(prev) ? prev : [])]);
    setSerials((prev) => ({ ...(prev || DEFAULT_SERIALS), taskNext: ((prev && prev.taskNext) || 101) + 1 }));
    if (hasAssignee) {
      setNotifications((prev) => [
        {
          id: `NTF-${Date.now()}`,
          type: 'task_assigned',
          refId: code,
          targetRole: 'Employee',
          targetEmployeeId: data.assigneeId,
          title: `New Task Assigned (${code})`,
          message: `${safeText(currentUser.fullName)} assigned "${safeText(data.title)}" (Expected Time: ${safeText(data.expectedTime)}).`,
          time: formatClockNow(),
          read: false,
          resolved: false
        },
        ...(Array.isArray(prev) ? prev : [])
      ]);
    }
    recordActivity(
      'Tasks',
      hasAssignee ? 'Task Assigned' : 'Task Created Unassigned',
      code,
      hasAssignee
        ? `Assigned "${safeText(data.title)}" to ${safeText(data.assigneeName)} (Expected: ${safeText(data.expectedTime)}).`
        : `Created unassigned task "${safeText(data.title)}" (Expected: ${safeText(data.expectedTime)}).`
    );
  };

  const handleBulkCreateTasks = (bulkRows = []) => {
    const validItems = (Array.isArray(bulkRows) ? bulkRows : []).filter(
      (r) => safeText(r?.title).trim() && r?.projectId
    );
    if (validItems.length === 0) return;

    const prefix = serials?.taskPrefix || 'TSK';
    const startNum = (serials && serials.taskNext) || 101;
    const today = new Date().toLocaleDateString('en-CA');
    const createdBy = safeText(currentUser?.username || currentUser?.fullName || currentUser?.id);
    const createdByName = safeText(currentUser?.fullName || currentUser?.username);
    const nowMs = Date.now();
    const nowClock = formatClockNow();

    const newTasks = validItems.map((item, idx) => {
      const code = `${prefix}-${startNum + idx}`;
      const hasAssignee = Boolean(item.assigneeId);
      return {
        id: code,
        code,
        title: safeText(item.title).trim(),
        projectId: item.projectId,
        assigneeId: item.assigneeId || '',
        assigneeName: hasAssignee ? safeText(item.assigneeName, 'Unassigned') : 'Unassigned',
        priority: safeText(item.priority, 'Medium'),
        expectedTime: safeText(item.expectedTime, '1:00'),
        description: safeText(item.description).trim(),
        createdBy,
        createdByName,
        createdDate: today,
        openedAt: '',
        openedTimestamp: null,
        solutionProvidedAt: '',
        workDoneTime: '',
        status: hasAssignee ? 'Assigned' : 'Unassigned',
        checklist: [],
        attachments: [],
        comments: []
      };
    });

    setTasks((prev) => [...newTasks, ...(Array.isArray(prev) ? prev : [])]);
    setSerials((prev) => ({
      ...(prev || DEFAULT_SERIALS),
      taskNext: ((prev && prev.taskNext) || 101) + newTasks.length
    }));

    const newNotifs = newTasks
      .filter((t) => Boolean(t.assigneeId))
      .map((t, idx) => ({
        id: `NTF-${nowMs + idx}`,
        type: 'task_assigned',
        refId: t.code,
        targetRole: 'Employee',
        targetEmployeeId: t.assigneeId,
        title: `New Task Assigned (${t.code})`,
        message: `${safeText(currentUser.fullName)} assigned "${safeText(t.title)}" (Expected Time: ${safeText(t.expectedTime)}).`,
        time: nowClock,
        read: false,
        resolved: false
      }));

    if (newNotifs.length > 0) {
      setNotifications((prev) => [...newNotifs, ...(Array.isArray(prev) ? prev : [])]);
    }

    const assignedCount = newTasks.filter((t) => Boolean(t.assigneeId)).length;
    const unassignedCount = newTasks.length - assignedCount;
    recordActivity(
      'Tasks',
      'Bulk Upload Tasks',
      `${prefix}-${startNum}..${prefix}-${startNum + newTasks.length - 1}`,
      `Bulk uploaded ${newTasks.length} tasks from Excel (${assignedCount} assigned, ${unassignedCount} unassigned).`
    );
  };

  const handleUpdateTask = (id, patch) => {
    const existing = (Array.isArray(tasks) ? tasks : []).find((t) => t.id === id);
    if (!existing) return;

    const nextPatch = { ...patch };
    const isAssigningNow =
      Object.prototype.hasOwnProperty.call(nextPatch, 'assigneeId') &&
      Boolean(nextPatch.assigneeId) &&
      nextPatch.assigneeId !== existing.assigneeId;
    const isUnassigningNow =
      Object.prototype.hasOwnProperty.call(nextPatch, 'assigneeId') && !nextPatch.assigneeId;

    if (isAssigningNow && existing.status === 'Unassigned' && !nextPatch.status) {
      nextPatch.status = 'Assigned';
    } else if (isUnassigningNow && existing.status === 'Assigned' && !nextPatch.status) {
      nextPatch.status = 'Unassigned';
    }

    setTasks((prev) =>
      (Array.isArray(prev) ? prev : []).map((t) => (t.id === id ? { ...t, ...nextPatch } : t))
    );

    if (isAssigningNow) {
      setNotifications((prev) => [
        {
          id: `NTF-${Date.now()}`,
          type: 'task_assigned',
          refId: existing.code,
          targetRole: 'Employee',
          targetEmployeeId: nextPatch.assigneeId,
          title: `New Task Assigned (${safeText(existing.code)})`,
          message: `${safeText(currentUser?.fullName || 'Manager')} assigned "${safeText(nextPatch.title || existing.title)}" (Expected Time: ${safeText(nextPatch.expectedTime || existing.expectedTime)}).`,
          time: formatClockNow(),
          read: false,
          resolved: false
        },
        ...(Array.isArray(prev) ? prev : [])
      ]);
      recordActivity(
        'Tasks',
        'Task Assigned',
        existing.code,
        `Assigned "${safeText(nextPatch.title || existing.title)}" to ${safeText(nextPatch.assigneeName)}.`
      );
    } else {
      recordActivity('Tasks', 'Updated Task', existing.code || id, `Updated task ${existing.code || id}.`);
    }
  };

  const handleBatchAssignTasks = (assignments = []) => {
    const valid = (Array.isArray(assignments) ? assignments : []).filter(
      (a) => a?.taskId && a?.employee?.id
    );
    if (valid.length === 0) return;

    const mapById = new Map(valid.map((a) => [a.taskId, a.employee]));
    const taskSnapshot = new Map((Array.isArray(tasks) ? tasks : []).map((t) => [t.id, t]));
    const nowMs = Date.now();
    const nowClock = formatClockNow();

    setTasks((prev) =>
      (Array.isArray(prev) ? prev : []).map((t) => {
        const emp = mapById.get(t.id);
        if (!emp) return t;
        return {
          ...t,
          assigneeId: emp.id,
          assigneeName: safeText(emp.name),
          status: t.status === 'Unassigned' ? 'Assigned' : t.status
        };
      })
    );

    const notifs = valid.map((a, idx) => {
      const target = taskSnapshot.get(a.taskId);
      return {
        id: `NTF-${nowMs + idx}`,
        type: 'task_assigned',
        refId: safeText(target?.code || a.taskId),
        targetRole: 'Employee',
        targetEmployeeId: a.employee.id,
        title: `New Task Assigned (${safeText(target?.code || a.taskId)})`,
        message: `${safeText(currentUser?.fullName || 'Manager')} assigned "${safeText(target?.title)}" (Expected Time: ${safeText(target?.expectedTime || '1:00')}).`,
        time: nowClock,
        read: false,
        resolved: false
      };
    });

    setNotifications((prev) => [...notifs, ...(Array.isArray(prev) ? prev : [])]);
    recordActivity(
      'Tasks',
      'Batch Task Assignment',
      `${valid.length} tasks`,
      `Manually assigned ${valid.length} unassigned task(s) to employees.`
    );
  };

  const handleApproveEmergency = (emgId) => {
    setEmergencyTasks((prev) =>
      (Array.isArray(prev) ? prev : []).map((e) => (e.id === emgId ? { ...e, approvalStatus: 'Approved' } : e))
    );
    setNotifications((prev) =>
      (Array.isArray(prev) ? prev : []).map((n) => (n.refId === emgId ? { ...n, resolved: true, read: true } : n))
    );
    recordActivity('Emergency Tasks', 'TL Approved', emgId, `Approved emergency work log ${emgId}.`);
  };

  const handleRescheduleEmergency = (emgId, additionalHHMM, notifId) => {
    const nowClock = formatClockNow();
    const targetEmg = (Array.isArray(emergencyTasks) ? emergencyTasks : []).find(
      (e) => e.id === emgId || e.code === emgId
    );
    if (!targetEmg) return;
    const reviewer = safeText(currentUser?.fullName || currentUser?.username, 'Manager');
    const addedMins = durationToMinutes(additionalHHMM);
    const nextEndMins = durationToMinutes(targetEmg.endTime) + addedMins;
    const nextEndTime = `${String(Math.floor(nextEndMins / 60)).padStart(2, '0')}:${String(nextEndMins % 60).padStart(2, '0')}`;

    setEmergencyTasks((prev) =>
      (Array.isArray(prev) ? prev : []).map((e) =>
        e.id === targetEmg.id
          ? {
              ...e,
              approvalStatus: 'Rescheduled',
              endTime: nextEndTime,
              additionalTime: additionalHHMM,
              rescheduledBy: reviewer,
              rescheduledAt: nowClock
            }
          : e
      )
    );
    setNotifications((prev) => [
      ...(Array.isArray(prev) ? prev : []).map((n) =>
        n.id === notifId || n.refId === targetEmg.id
          ? { ...n, resolved: true, read: true, reviewStatus: 'Rescheduled', additionalTime: additionalHHMM }
          : n
      ),
      {
        id: `NTF-${Date.now()}`,
        type: 'task_reviewed',
        refId: targetEmg.id,
        targetRole: 'Employee',
        targetEmployeeId: targetEmg.employeeId,
        title: `Emergency Task Rescheduled (${safeText(targetEmg.code)})`,
        message: `${reviewer} rescheduled "${safeText(targetEmg.title)}" with +${additionalHHMM} additional time (New End Time: ${nextEndTime}).`,
        time: nowClock,
        read: false,
        resolved: true
      }
    ]);
    recordActivity(
      'Emergency Tasks',
      'TL Rescheduled',
      targetEmg.code,
      `Rescheduled emergency work log ${targetEmg.code} with +${additionalHHMM} additional time (New End Time: ${nextEndTime}).`
    );
  };

  const handleBackupData = () => {
    try {
      const snapshot = {
        exportedAt: new Date().toISOString(),
        company,
        departments,
        domains,
        clients,
        employees,
        projects,
        tasks,
        emergencyTasks,
        users: safeUsersDirectory,
        serials,
        notifications,
        activityLogs,
        rescheduleLogs,
        passwordChangeLogs,
        settings: {
          darkMode,
          lang,
          paletteId,
          aiEnabled,
          botScale,
          notificationsEnabled,
          showDayAndDate
        }
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Techconz_Nexora_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      recordActivity('System', 'Backup Exported', 'SNAPSHOT', 'Exported full workspace JSON backup.');
      setBackupBanner('Backup JSON downloaded successfully!');
      setTimeout(() => setBackupBanner(''), 3000);
    } catch {
      setBackupBanner('Failed to create backup file.');
      setTimeout(() => setBackupBanner(''), 3000);
    }
  };

  const handleRestoreData = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}'));
        if (parsed.company && typeof parsed.company === 'object') setCompany(parsed.company);
        if (Array.isArray(parsed.departments) && parsed.departments.length > 0) setDepartments(parsed.departments);
        if (Array.isArray(parsed.domains) && parsed.domains.length > 0) setDomains(parsed.domains);
        if (Array.isArray(parsed.clients) && parsed.clients.length > 0) setClients(parsed.clients);
        if (Array.isArray(parsed.employees) && parsed.employees.length > 0) setEmployees(parsed.employees);
        if (Array.isArray(parsed.projects) && parsed.projects.length > 0) setProjects(parsed.projects);
        if (Array.isArray(parsed.tasks) && parsed.tasks.length > 0) setTasks(parsed.tasks);
        if (Array.isArray(parsed.emergencyTasks)) setEmergencyTasks(parsed.emergencyTasks);
        if (Array.isArray(parsed.users) && parsed.users.length > 0) {
          setUsers((prev) =>
            parsed.users.map((u) => {
              const existingMatch = (Array.isArray(prev) ? prev : []).find(
                (p) => p.id === u.id || safeText(p.username).toLowerCase() === safeText(u.username).toLowerCase()
              );
              return migrateUserWithoutPlaintext({
                ...(existingMatch?.passwordHash ? { passwordHash: existingMatch.passwordHash } : {}),
                ...u
              });
            })
          );
        }
        if (parsed.serials && typeof parsed.serials === 'object') setSerials(parsed.serials);
        if (Array.isArray(parsed.notifications)) setNotifications(parsed.notifications);
        if (Array.isArray(parsed.activityLogs)) setActivityLogs(parsed.activityLogs);
        if (Array.isArray(parsed.rescheduleLogs)) setRescheduleLogs(parsed.rescheduleLogs);
        if (Array.isArray(parsed.passwordChangeLogs)) setPasswordChangeLogs(parsed.passwordChangeLogs);
        if (parsed.settings && typeof parsed.settings === 'object') {
          if (typeof parsed.settings.darkMode === 'boolean') setDarkMode(parsed.settings.darkMode);
          if (parsed.settings.lang === 'EN' || parsed.settings.lang === 'TA') setLang(parsed.settings.lang);
          if (typeof parsed.settings.paletteId === 'string') setPaletteId(parsed.settings.paletteId);
          if (typeof parsed.settings.aiEnabled === 'boolean') setAiEnabled(parsed.settings.aiEnabled);
          if (typeof parsed.settings.botScale === 'number') setBotScale(normalizeBotScale(parsed.settings.botScale));
          if (typeof parsed.settings.notificationsEnabled === 'boolean') {
            setNotificationsEnabled(parsed.settings.notificationsEnabled);
          }
          if (typeof parsed.settings.showDayAndDate === 'boolean') setShowDayAndDate(parsed.settings.showDayAndDate);
        }
        recordActivity('System', 'Backup Restored', 'SNAPSHOT', `Restored workspace data from ${file.name}.`);
        setBackupBanner('Workspace data restored successfully!');
        setTimeout(() => setBackupBanner(''), 3000);
      } catch {
        setBackupBanner('Invalid backup JSON file.');
        setTimeout(() => setBackupBanner(''), 3000);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const activeUserPerms = currentUser.permissions || buildRolePermissions(currentUser.role);
  const hasScreenView = (key, fallback) =>
    activeUserPerms && activeUserPerms[key] && typeof activeUserPerms[key].view === 'boolean'
      ? activeUserPerms[key].view
      : fallback;

  const navItems = [
    { key: 'dashboard', label: lang === 'TA' ? 'டாஷ்போர்டு' : 'Dashboard', icon: 'dashboard', visible: hasScreenView('dashboard', true) },
    { key: 'company', label: lang === 'TA' ? 'நிறுவன அமைப்பு' : 'Company Setup', icon: 'building', visible: hasScreenView('company', isAdminOrTL) },
    { key: 'clients', label: lang === 'TA' ? 'வாடிக்கையாளர்' : 'Client', icon: 'client', visible: hasScreenView('clients', true) },
    { key: 'projects', label: lang === 'TA' ? 'திட்டங்கள்' : 'Projects Master', icon: 'folder', visible: hasScreenView('projects', true) },
    { key: 'tasks', label: lang === 'TA' ? 'பணி மேலாண்மை' : 'Task Management', icon: 'tasks', visible: hasScreenView('tasks', true) },
    { key: 'emergency', label: lang === 'TA' ? 'அவசர பணிகள்' : 'Emergency Tasks', icon: 'alert', visible: hasScreenView('emergency', true) },
    { key: 'notifications', label: lang === 'TA' ? 'அறிவிப்புகள்' : 'Notifications', icon: 'bell', visible: hasScreenView('notifications', true) },
    { key: 'activity_log', label: lang === 'TA' ? 'செயல்பாட்டு பதிவு' : 'Activity Log', icon: 'activity', visible: hasScreenView('activity_log', true) },
    { key: 'reports', label: lang === 'TA' ? 'அறிக்கைகள்' : 'Reports', icon: 'chart', visible: hasScreenView('reports', true) },
    { key: 'users', label: lang === 'TA' ? 'பயனர் மேலாண்மை' : 'User Management', icon: 'users', visible: hasScreenView('users', isAdminOrTL) }
  ].filter((item) => item.visible);

  const activeNavLabel = navItems.find((i) => i.key === activeTab)?.label || 'Dashboard';

  const handleManualLogout = () => {
    setSidebarOpen(false);
    try {
      window.localStorage.removeItem(STORAGE_KEYS.AUTH_SESSION);
      window.localStorage.removeItem(STORAGE_KEYS.ACTIVE_TAB);
      window.localStorage.removeItem(STORAGE_KEYS.ACTIVE_REPORT);
    } catch {}
    setActiveTab('dashboard');
    setCurrentUser(null);
  };

  return (
    <AppErrorBoundary>
      <style>{`
        .tf-brand-btn {
          background: linear-gradient(135deg, var(--tf-primary, #4f46e5), var(--tf-secondary, #0d9488));
        }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
      <div
        ref={shellRef}
        className={`h-screen flex overflow-hidden transition-colors duration-200 ${
          darkMode ? 'tf-dark bg-slate-950 text-slate-100' : 'bg-slate-100/80 text-slate-900'
        }`}
      >
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[35] lg:hidden"
          />
        )}

        <aside
          className={`fixed inset-y-0 left-0 z-40 w-60 lg:w-[228px] shrink-0 flex flex-col justify-between border-r overflow-hidden shadow-xs transition-transform duration-200 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          } ${
            darkMode
              ? 'bg-slate-900 border-slate-800 text-slate-200'
              : 'bg-white border-slate-200/80 text-slate-700'
          }`}
        >
          <div className="p-4 space-y-4 overflow-y-auto no-scrollbar">
            <div className="flex items-center justify-between lg:justify-center px-1.5 py-1 min-h-[46px]">
              {company?.logoDataUrl ? (
                <TransparentLogo
                  src={company.logoDataUrl}
                  alt={safeText(company?.name, 'Company Logo')}
                  className="max-h-10 max-w-full w-auto h-auto object-contain select-none"
                />
              ) : (
                <NexoraBrandLogo theme={darkMode ? 'dark' : 'light'} size="md" />
              )}
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close Navigation Menu"
                className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Icon name="x" className="w-4 h-4" />
              </button>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const isActive = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setSelectedNotifId(null);
                      if (item.key !== 'reports') {
                        try {
                          window.localStorage.setItem(STORAGE_KEYS.ACTIVE_REPORT, 'hub');
                        } catch {}
                      }
                      setActiveTab(item.key);
                      setSidebarOpen(false);
                    }}
                    style={
                      isActive
                        ? {
                            background: 'linear-gradient(135deg, var(--tf-primary, #4f46e5), var(--tf-secondary, #0d9488))'
                          }
                        : undefined
                    }
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl text-[11.5px] font-bold transition cursor-pointer ${
                      isActive
                        ? 'text-white shadow-md'
                        : darkMode
                        ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon name={item.icon} className="w-4 h-4 shrink-0" />
                      <span className="truncate">{safeText(item.label)}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div
            className={`p-3.5 border-t space-y-2 shrink-0 ${
              darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/80'
            }`}
          >
            <div
              className={`px-3 py-1.5 rounded-xl border ${
                darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-200/80'
              }`}
            >
              <div className="text-[11.5px] font-extrabold truncate">{safeText(currentUser?.fullName)}</div>
              <div style={{ color: 'var(--tf-primary, #4f46e5)' }} className="text-[10px] font-extrabold">
                {safeText(currentUser?.role)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                setCpCurrent('');
                setCpNew('');
                setCpConfirm('');
                setCpError('');
                setCpSuccess('');
                setChangePassOpen(true);
              }}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50/80 hover:bg-indigo-100 text-indigo-700 text-[11.5px] font-bold border border-indigo-200/80 cursor-pointer transition"
            >
              <Icon name="shield" className="w-3.5 h-3.5" />
              Change Password
            </button>
            <button
              type="button"
              onClick={handleManualLogout}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-rose-50 text-slate-700 hover:text-rose-600 text-[11.5px] font-bold border border-slate-200 hover:border-rose-200 cursor-pointer transition"
            >
              <Icon name="logout" className="w-3.5 h-3.5" />
              Switch User / Logout
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 h-full lg:pl-[228px] pt-14 flex flex-col">
          <header
            className={`fixed top-0 right-0 left-0 lg:left-[228px] h-14 px-3.5 sm:px-5 border-b flex items-center justify-between gap-2.5 sm:gap-3 z-30 shrink-0 ${
              darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/80'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open Navigation Menu"
                className="lg:hidden p-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <Icon name="menu" className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 text-[11.5px] min-w-0 truncate">
                <span className="hidden md:inline font-semibold text-slate-500 truncate">
                  {safeText(company?.name, 'Nexora Task One')}
                </span>
                <span className="hidden md:inline text-slate-300">/</span>
                <span style={{ color: 'var(--tf-primary, #4f46e5)' }} className="font-extrabold truncate">
                  {safeText(activeNavLabel)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {showDayAndDate && (
                <span className="hidden sm:inline-flex px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 text-[10.5px] font-bold whitespace-nowrap">
                  {formatTodayPill()}
                </span>
              )}

              <button
                type="button"
                onClick={() => setLang((l) => (l === 'EN' ? 'TA' : 'EN'))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Icon name="globe" className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">{lang === 'EN' ? 'English' : 'தமிழ்'}</span>
              </button>

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Icon name={darkMode ? 'sun' : 'moon'} className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
              </button>

              <div ref={paletteRef} className="relative">
                <button
                  type="button"
                  onClick={() => setPaletteOpen((o) => !o)}
                  title="Color Theme Palette"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Icon name="palette" className="w-3.5 h-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">Color</span>
                </button>

                {paletteOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 p-3 z-50 space-y-1.5">
                    <div className="text-[10px] font-extrabold uppercase text-slate-400 px-2 pb-1">
                      Color Palette
                    </div>
                    {COLOR_PALETTES.map((pal) => (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() => {
                          setPaletteId(pal.id);
                          setPaletteOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          paletteId === pal.id ? 'bg-indigo-50 text-indigo-900' : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            style={{ background: `linear-gradient(135deg, ${pal.primary}, ${pal.secondary})` }}
                            className="w-3.5 h-3.5 rounded-full"
                          />
                          <span>{pal.name}</span>
                        </span>
                        {paletteId === pal.id && <Icon name="check" className="w-3.5 h-3.5 text-indigo-600" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  title="Notifications"
                  className="relative p-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Icon name="bell" className="w-4 h-4 text-indigo-600" />
                  {unreadCount > 0 && (
                    <span
                      aria-label={`${unreadCount} unread notifications`}
                      className="min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[9.5px] font-extrabold leading-none flex items-center justify-center absolute -top-1.5 -right-1.5 shadow-sm ring-2 ring-white dark:ring-slate-900"
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-1.5rem))] bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-50">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold">Notifications ({myNotifications.length})</span>
                        {unreadCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                            {unreadCount} Unread
                          </span>
                        )}
                      </div>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const visibleIds = new Set(myNotifications.map((item) => item.id));
                            setNotifications((prev) =>
                              prev.map((n) => (visibleIds.has(n.id) ? { ...n, read: true } : n))
                            );
                          }}
                          className="text-[11px] font-bold text-slate-500 hover:text-indigo-600 hover:underline cursor-pointer shrink-0"
                        >
                          Mark All Read
                        </button>
                      )}
                    </div>
                    <div className="max-h-[440px] overflow-y-auto divide-y divide-slate-100">
                      {myNotifications.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400">No notifications</div>
                      ) : (
                        myNotifications.slice(0, 15).map((n) => {
                          const linkedTask = (Array.isArray(tasks) ? tasks : []).find(
                            (t) => t.id === n.refId || t.code === n.refId
                          );
                          const linkedEmergency = (Array.isArray(emergencyTasks) ? emergencyTasks : []).find(
                            (e) => e.id === n.refId || e.code === n.refId
                          );
                          const taskReviewState =
                            n.reviewStatus || linkedTask?.approvalStatus || linkedEmergency?.approvalStatus;
                          const addedTimeLabel =
                            n.additionalTime || linkedTask?.additionalTime || linkedEmergency?.additionalTime;

                          const handleSelectNotificationFromBell = () => {
                            setNotifications((prev) =>
                              prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
                            );
                            setSelectedNotifId(n.id);
                            setSelectedNotifNonce((c) => c + 1);
                            setNotifOpen(false);
                            setActiveTab('notifications');
                          };

                          return (
                            <div
                              key={n.id}
                              role="button"
                              tabIndex={0}
                              onClick={handleSelectNotificationFromBell}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleSelectNotificationFromBell();
                                }
                              }}
                              className={`group p-3.5 text-xs space-y-2 cursor-pointer transition ${
                                !n.read ? 'bg-indigo-50/35 hover:bg-indigo-50/70' : 'hover:bg-slate-50/90'
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                {!n.read && (
                                  <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
                                )}
                                <span className="font-bold text-slate-900">{safeText(n.title)}</span>
                                {n.refId && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                                    {safeText(n.refId)}
                                  </span>
                                )}
                                {taskReviewState === 'Approved' && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                    Approved
                                  </span>
                                )}
                                {taskReviewState === 'Rescheduled' && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold">
                                    Rescheduled{addedTimeLabel ? ` (+${addedTimeLabel})` : ''}
                                  </span>
                                )}
                                {n.resolved && taskReviewState !== 'Rescheduled' && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                    {linkedTask?.status === 'Close' ? 'Closed' : 'Resolved'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 leading-relaxed">{safeText(n.message)}</p>
                              <NotificationActionControls
                                notification={n}
                                linkedTask={linkedTask}
                                linkedEmergency={linkedEmergency}
                                isAdminOrTL={isAdminOrTL}
                                compact
                                onApproveEmergency={handleApproveEmergency}
                                onRescheduleEmergency={handleRescheduleEmergency}
                                onApproveTaskFromNotif={handleApproveSubmittedTask}
                                onRescheduleTaskFromNotif={handleRescheduleSubmittedTask}
                                onCloseTaskFromNotif={handleTaskStatusChange}
                                onOpenTaskDrawer={(taskId) => setSelectedTaskId(taskId)}
                                onMarkRead={(id) =>
                                  setNotifications((prev) =>
                                    prev.map((item) => (item.id === id ? { ...item, read: true } : item))
                                  )
                                }
                                onClosePanel={() => setNotifOpen(false)}
                              />
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                title="Workspace Settings & Backup"
                className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Icon name="settings" className="w-4 h-4 text-indigo-600" />
              </button>
            </div>
          </header>

          <div ref={mainScrollRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
            {backupBanner && (
              <div className="mx-4 sm:mx-5 mt-3.5 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700">
                {backupBanner}
              </div>
            )}

            <main className="p-3.5 sm:p-5 pb-20 sm:pb-20 max-w-[1440px] w-full mx-auto">
            {activeTab === 'dashboard' && (
              <DashboardView
                currentUser={currentUser}
                projects={projects}
                tasks={tasks}
                emergencyTasks={emergencyTasks}
                employees={employees}
                nextEmergencyCode={nextEmergencyCode}
                onCreateEmergencyTask={(payload) => {
                  const code = nextEmergencyCode;
                  const newEmg = { id: code, code, createdDate: new Date().toLocaleDateString('en-CA'), ...payload };
                  setEmergencyTasks((prev) => [newEmg, ...(Array.isArray(prev) ? prev : [])]);
                  setSerials((prev) => ({
                    ...(prev || DEFAULT_SERIALS),
                    emergencyNext: ((prev && prev.emergencyNext) || 101) + 1
                  }));
                  setNotifications((prev) => [
                    {
                      id: `NTF-${Date.now()}`,
                      type: 'emergency_approval',
                      refId: code,
                      targetRole: 'Team Leader',
                      targetEmployeeId: payload.managerId,
                      title: `Emergency Task Approval (${code})`,
                      message: `${safeText(payload.employeeName)} started client emergency work "${safeText(payload.title)}".`,
                      time: formatClockNow(),
                      read: false,
                      resolved: false
                    },
                    ...(Array.isArray(prev) ? prev : [])
                  ]);
                  recordActivity('Emergency Tasks', 'Logged Emergency', code, `Logged emergency work "${safeText(payload.title)}".`);
                }}
                darkMode={darkMode}
                onNavigate={(tab) => setActiveTab(tab)}
              />
            )}

            {activeTab === 'company' && (
              <CompanySetupView
                company={company}
                onSaveCompany={(next) => {
                  setCompany(next);
                  recordActivity('Company Setup', 'Updated Profile', 'COMPANY', 'Updated company profile details.');
                }}
                departments={departments}
                onCreateDepartment={(d) => {
                  const id = `DPT-${101 + departments.length}`;
                  setDepartments((prev) => [...prev, { id, ...d }]);
                  recordActivity('Company Setup', 'Created Department', id, `Created department ${d.name}.`);
                }}
                onUpdateDepartment={(id, patch) => {
                  setDepartments((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
                  recordActivity('Company Setup', 'Updated Department', id, `Updated department ${id}.`);
                }}
                onDeleteDepartment={(id) => {
                  setDepartments((prev) => prev.filter((d) => d.id !== id));
                  recordActivity('Company Setup', 'Deleted Department', id, `Deleted department ${id}.`);
                }}
                domains={domains}
                onCreateDomain={(dom) => {
                  setDomains((prev) => [...prev, dom]);
                  recordActivity('Company Setup', 'Created Domain', dom.id, `Created domain ${dom.name}.`);
                }}
                onUpdateDomain={(id, patch) => {
                  setDomains((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
                  recordActivity('Company Setup', 'Updated Domain', id, `Updated domain ${id}.`);
                }}
                onDeleteDomain={(id) => {
                  setDomains((prev) => prev.filter((d) => d.id !== id));
                  recordActivity('Company Setup', 'Deleted Domain', id, `Deleted domain ${id}.`);
                }}
                employees={employees}
                nextEmployeeCode={nextEmployeeCode}
                onCreateEmployee={(emp) => {
                  const code = nextEmployeeCode;
                  setEmployees((prev) => [...prev, { id: code, code, ...emp }]);
                  setSerials((prev) => ({
                    ...(prev || DEFAULT_SERIALS),
                    employeeNext: ((prev && prev.employeeNext) || 101) + 1
                  }));
                  recordActivity('Company Setup', 'Created Employee', code, `Added employee ${emp.name}.`);
                }}
                onUpdateEmployee={(id, patch) => {
                  setEmployees((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
                  recordActivity('Company Setup', 'Updated Employee', id, `Updated employee ${id}.`);
                }}
                onDeleteEmployee={(id) => {
                  setEmployees((prev) => prev.filter((e) => e.id !== id));
                  recordActivity('Company Setup', 'Deleted Employee', id, `Deleted employee ${id}.`);
                }}
                serials={serials}
                onSaveSerials={(nextSerials) => {
                  setSerials(nextSerials);
                  recordActivity('Company Setup', 'Updated Numbering', 'SERIALS', 'Updated document numbering rules.');
                }}
              />
            )}

            {activeTab === 'clients' && (
              <ClientsMasterView
                clients={clients}
                projects={projects}
                canManage={isAdminOrTL}
                nextClientCode={nextClientCode}
                onCreateClient={(data) => {
                  const id = nextClientCode;
                  setClients((prev) => [...prev, { id, ...data }]);
                  setSerials((prev) => ({
                    ...(prev || DEFAULT_SERIALS),
                    clientNext: ((prev && prev.clientNext) || 101) + 1
                  }));
                  recordActivity('Clients', 'Created Client', id, `Created client ${data.name}.`);
                }}
                onUpdateClient={(id, patch) => {
                  setClients((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
                  recordActivity('Clients', 'Updated Client', id, `Updated client ${id}.`);
                }}
                onDeleteClient={(id) => {
                  setClients((prev) => prev.filter((c) => c.id !== id));
                  recordActivity('Clients', 'Deleted Client', id, `Deleted client ${id}.`);
                }}
              />
            )}

            {activeTab === 'projects' && (
              <ProjectsMasterView
                projects={projects}
                tasks={tasks}
                clients={clients}
                domains={domains}
                departments={departments}
                employees={employees}
                canManage={isAdminOrTL}
                nextProjectCode={nextProjectCode}
                onCreateProject={(data) => {
                  const code = nextProjectCode;
                  setProjects((prev) => [{ id: code, code, ...data }, ...prev]);
                  setSerials((prev) => ({
                    ...(prev || DEFAULT_SERIALS),
                    projectNext: ((prev && prev.projectNext) || 101) + 1
                  }));
                  recordActivity('Projects', 'Created Project', code, `Created project ${data.name}.`);
                }}
                onUpdateProject={(id, patch) => {
                  setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
                  recordActivity('Projects', 'Updated Project', id, `Updated project ${id}.`);
                }}
                onDeleteProject={(id) => {
                  setProjects((prev) => prev.filter((p) => p.id !== id));
                  recordActivity('Projects', 'Deleted Project', id, `Deleted project ${id}.`);
                }}
              />
            )}

            {activeTab === 'tasks' && (
              <TaskManagementView
                currentUser={currentUser}
                projects={projects}
                tasks={tasks}
                employees={employees}
                users={users}
                nextTaskCode={nextTaskCode}
                onCreateTask={handleCreateTask}
                onBulkCreateTasks={handleBulkCreateTasks}
                onUpdateTask={handleUpdateTask}
                onBatchAssignTasks={handleBatchAssignTasks}
                onDeleteTask={(id) => {
                  setTasks((prev) => prev.filter((t) => t.id !== id));
                  recordActivity('Tasks', 'Deleted Task', id, `Deleted task ${id}.`);
                }}
                onTaskStatusChange={handleTaskStatusChange}
                onApproveTask={handleApproveSubmittedTask}
                onRescheduleTask={handleRescheduleSubmittedTask}
                onOpenTaskDrawer={(taskId) => setSelectedTaskId(taskId)}
              />
            )}

            {activeTab === 'emergency' && (
              <EmergencyTaskView
                currentUser={currentUser}
                projects={projects}
                employees={employees}
                emergencyTasks={emergencyTasks}
                nextEmergencyCode={nextEmergencyCode}
                onCreateEmergencyTask={(payload) => {
                  const code = nextEmergencyCode;
                  setEmergencyTasks((prev) => [{ id: code, code, createdDate: new Date().toLocaleDateString('en-CA'), ...payload }, ...prev]);
                  setSerials((prev) => ({
                    ...(prev || DEFAULT_SERIALS),
                    emergencyNext: ((prev && prev.emergencyNext) || 101) + 1
                  }));
                  setNotifications((prev) => [
                    {
                      id: `NTF-${Date.now()}`,
                      type: 'emergency_approval',
                      refId: code,
                      targetRole: 'Team Leader',
                      targetEmployeeId: payload.managerId,
                      title: `Emergency Task Approval (${code})`,
                      message: `${safeText(payload.employeeName)} started client emergency work "${safeText(payload.title)}".`,
                      time: formatClockNow(),
                      read: false,
                      resolved: false
                    },
                    ...(Array.isArray(prev) ? prev : [])
                  ]);
                  recordActivity('Emergency Tasks', 'Logged Emergency', code, `Logged emergency work "${safeText(payload.title)}".`);
                }}
                onApproveEmergencyTask={handleApproveEmergency}
                onRescheduleEmergencyTask={handleRescheduleEmergency}
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsScreenView
                currentUser={currentUser}
                notifications={myNotifications}
                tasks={tasks}
                emergencyTasks={emergencyTasks}
                selectedNotificationId={selectedNotifId}
                selectedNotificationNonce={selectedNotifNonce}
                onClearSelectedNotification={() => setSelectedNotifId(null)}
                onMarkRead={(id) =>
                  setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)))
                }
                onMarkAllRead={() =>
                  setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                }
                onApproveEmergency={handleApproveEmergency}
                onRescheduleEmergency={handleRescheduleEmergency}
                onApproveTaskFromNotif={handleApproveSubmittedTask}
                onRescheduleTaskFromNotif={handleRescheduleSubmittedTask}
                onCloseTaskFromNotif={handleTaskStatusChange}
                onOpenTaskDrawer={(taskId) => setSelectedTaskId(taskId)}
              />
            )}

            {activeTab === 'activity_log' && (
              <ActivityLogView
                currentUser={currentUser}
                activityLogs={activityLogs}
                onClearLogs={() => setActivityLogs([])}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                currentUser={currentUser}
                clients={clients}
                projects={projects}
                tasks={tasks}
                emergencyTasks={emergencyTasks}
                employees={employees}
                departments={departments}
                rescheduleLogs={rescheduleLogs}
                passwordChangeLogs={passwordChangeLogs}
                users={safeUsersDirectory}
                onAdminResetPassword={
                  currentUser?.role === 'Admin'
                    ? async (targetRec, newPass) => {
                        if (currentUser?.role !== 'Admin') {
                          return { success: false, message: 'Only Admin users can reset passwords.' };
                        }
                        const targetKey = safeText(targetRec?.accountId || targetRec?.userId).trim().toLowerCase();
                        const matchedTarget = (Array.isArray(users) ? users : []).find(
                          (u) =>
                            u.id.toLowerCase() === targetKey ||
                            safeText(u.username).trim().toLowerCase() === safeText(targetRec?.userId).trim().toLowerCase()
                        );
                        if (!matchedTarget) {
                          return { success: false, message: 'User account not found in User Management.' };
                        }
                        const res = await fetch('/api/auth/admin-password-reset', {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            'x-user-role': currentUser.role
                          },
                          body: JSON.stringify({
                            targetUserId: matchedTarget.username || matchedTarget.id,
                            employeeName: targetRec?.employeeName || matchedTarget.fullName,
                            department: targetRec?.department || ''
                          })
                        }).catch(() => null);
                        if (res && !res.ok) {
                          const errPayload = await res.json().catch(() => ({}));
                          return { success: false, message: errPayload?.message || 'Admin authorization failed.' };
                        }
                        const nextDigest = createPasswordDigest(newPass);
                        setUsers((prev) =>
                          (Array.isArray(prev) ? prev : []).map((u) =>
                            u.id === matchedTarget.id
                              ? migrateUserWithoutPlaintext({
                                  ...u,
                                  passwordHash: nextDigest,
                                  hasActivePassword: u.status !== 'Inactive'
                                })
                              : u
                          )
                        );
                        if (currentUser?.id === matchedTarget.id) {
                          setCurrentUser((prev) =>
                            prev && prev.id === matchedTarget.id
                              ? stripUserAuthSecrets({ ...prev, hasActivePassword: true })
                              : prev
                          );
                        }
                        recordPasswordChangeAudit({
                          targetUser: stripUserAuthSecrets(matchedTarget),
                          actionType: 'Password Reset'
                        });
                        return { success: true };
                      }
                    : undefined
                }
              />
            )}

            {activeTab === 'users' && (
              <UserManagementView
                users={safeUsersDirectory}
                employees={employees}
                onCreateUser={(data) => {
                  const id = `USR-${101 + users.length}`;
                  const { newPassword, password: legacyPassword, ...safeFields } = data || {};
                  const plainSecret = safeText(newPassword || legacyPassword, '123');
                  const created = migrateUserWithoutPlaintext({
                    id,
                    ...safeFields,
                    passwordHash: createPasswordDigest(plainSecret)
                  });
                  setUsers((prev) => [...prev, created]);
                  recordActivity('Users', 'Created User', id, `Created user account ${created.username}.`);
                }}
                onUpdateUser={(id, patch) => {
                  const existingUser = (Array.isArray(users) ? users : []).find((u) => u.id === id);
                  const { newPassword, password: legacyPassword, ...safePatch } = patch || {};
                  const candidateNewPass = safeText(newPassword || legacyPassword).trim();
                  const passwordDidChange = Boolean(
                    existingUser &&
                      candidateNewPass &&
                      !verifyUserPassword(existingUser, candidateNewPass)
                  );
                  const nextStatus = safeText(safePatch.status || existingUser?.status, 'Active');
                  const nextDigest = candidateNewPass
                    ? createPasswordDigest(candidateNewPass)
                    : existingUser?.passwordHash;
                  const finalPatch = {
                    ...safePatch,
                    ...(nextDigest ? { passwordHash: nextDigest } : {}),
                    hasActivePassword: nextStatus !== 'Inactive' && Boolean(nextDigest)
                  };
                  setUsers((prev) => prev.map((u) => (u.id === id ? migrateUserWithoutPlaintext({ ...u, ...finalPatch }) : u)));
                  if (currentUser?.id === id) {
                    setCurrentUser((prev) =>
                      prev && prev.id === id ? stripUserAuthSecrets({ ...prev, ...safePatch, hasActivePassword: finalPatch.hasActivePassword }) : prev
                    );
                  }
                  if (passwordDidChange) {
                    recordPasswordChangeAudit({
                      targetUser: stripUserAuthSecrets({ ...existingUser, ...finalPatch }),
                      actionType: 'Password Changed'
                    });
                  } else {
                    recordActivity('Users', 'Updated User', id, `Updated user account ${id}.`);
                  }
                }}
                onDeleteUser={(id) => {
                  setUsers((prev) => prev.filter((u) => u.id !== id));
                  recordActivity('Users', 'Deleted User', id, `Deleted user account ${id}.`);
                }}
              />
            )}
            </main>
          </div>
        </div>

        <TaskDetailsDrawer
          task={selectedTask}
          project={selectedTaskProject}
          employees={employees}
          currentUser={currentUser}
          onClose={() => setSelectedTaskId(null)}
          onTaskStatusChange={handleTaskStatusChange}
          onApproveTask={handleApproveSubmittedTask}
          onRescheduleTask={handleRescheduleSubmittedTask}
          onUpdateTask={handleUpdateTask}
        />

        <NexoraAiAssistant
          enabled={aiEnabled}
          botSize={botScale}
          currentUser={currentUser}
          clients={clients}
          projects={projects}
          tasks={tasks}
          emergencyTasks={emergencyTasks}
          employees={employees}
          users={safeUsersDirectory}
          rescheduleLogs={rescheduleLogs}
          passwordChangeLogs={passwordChangeLogs}
          isOpen={aiChatOpen}
          setIsOpen={setAiChatOpen}
          containerRef={aiRef}
        />

        {settingsOpen && (
          <div
            onClick={() => setSettingsOpen(false)}
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white text-slate-900 rounded-2xl max-w-[520px] w-full max-h-[90vh] overflow-y-auto p-5 shadow-2xl border border-slate-200 space-y-4"
            >
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900 leading-tight">Settings</h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Customize display preferences, alerts, assistant visibility, and data snapshots
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close Settings"
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <Icon name="x" className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  PREFERENCES &amp; DISPLAY
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between gap-2 p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900">Language</div>
                      <div className="text-[11px] text-slate-500 truncate">English / Tamil labels</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLang((l) => (l === 'EN' ? 'TA' : 'EN'))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer shrink-0"
                    >
                      <Icon name="globe" className="w-3.5 h-3.5 text-indigo-600" />
                      {lang === 'EN' ? 'English' : 'தமிழ்'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900">Theme</div>
                      <div className="text-[11px] text-slate-500 truncate">Light / Dark mode</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDarkMode((d) => !d)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer shrink-0"
                    >
                      <Icon name={darkMode ? 'sun' : 'moon'} className="w-3.5 h-3.5 text-indigo-600" />
                      {darkMode ? 'Dark' : 'Light'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900">Color</div>
                      <div className="text-[11px] text-slate-500 truncate">Accent palette</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {COLOR_PALETTES.map((pal) => {
                        const isSelected = paletteId === pal.id;
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            title={pal.name}
                            aria-label={`Select ${pal.name} color palette`}
                            onClick={() => setPaletteId(pal.id)}
                            style={{ backgroundColor: pal.primary }}
                            className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                              isSelected
                                ? 'ring-2 ring-slate-900 dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-slate-900 scale-105'
                                : 'hover:scale-105'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900">Day &amp; Date</div>
                      <div className="text-[11px] text-slate-500 truncate">Header date badge</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowDayAndDate((v) => !v)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer shrink-0 transition-colors ${
                        showDayAndDate
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                      }`}
                    >
                      {showDayAndDate ? 'Show' : 'Hide'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  NOTIFICATIONS &amp; ASSISTANT
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between gap-2 p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900">Notification</div>
                      <div className="text-[11px] text-slate-500 truncate">Alert bell &amp; reminders</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotificationsEnabled((v) => !v)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer shrink-0 transition-colors ${
                        notificationsEnabled
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                      }`}
                    >
                      {notificationsEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 p-3.5 rounded-2xl border border-slate-200 bg-white">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 leading-tight">
                        Nexora AI Assistant
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">Team Leader &amp; Admin bot</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAiEnabled((v) => !v)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer shrink-0 transition-colors ${
                        aiEnabled
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                      }`}
                    >
                      {aiEnabled ? 'AI: ON' : 'AI: OFF'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl border border-slate-200 bg-white">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900">AI Bot Size</div>
                    <div className="text-[11px] text-slate-500">
                      Decrease (−) or increase (+) assistant size ({botScale.toFixed(1)}x)
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      title="Decrease AI Bot Size"
                      aria-label="Decrease AI Bot Size"
                      onClick={() => setBotScale((s) => Math.max(0.6, +(s - 0.1).toFixed(2)))}
                      className="w-8 h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-700 flex items-center justify-center cursor-pointer"
                    >
                      −
                    </button>
                    {BOT_SIZE_LEVELS.map((lvl) => {
                      const isActive = Math.abs(botScale - lvl.scale) < 0.05;
                      return (
                        <button
                          key={lvl.id}
                          type="button"
                          title={lvl.label}
                          onClick={() => setBotScale(lvl.scale)}
                          className={`min-w-8 h-8 px-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center cursor-pointer transition-colors ${
                            isActive
                              ? 'tf-brand-btn text-white border border-transparent shadow-2xs'
                              : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          {lvl.short}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      title="Increase AI Bot Size"
                      aria-label="Increase AI Bot Size"
                      onClick={() => setBotScale((s) => Math.min(1.4, +(s + 0.1).toFixed(2)))}
                      className="w-8 h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-700 flex items-center justify-center cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  DATA BACKUP &amp; RESTORE
                </div>
                <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">Workspace Snapshot (JSON)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Download full backup or restore clients, projects, tasks &amp; settings
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleBackupData}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl tf-brand-btn text-white text-xs font-extrabold cursor-pointer shadow-2xs"
                    >
                      <Icon name="download" className="w-4 h-4" />
                      Backup
                    </button>
                    <input
                      ref={restoreInputRef}
                      type="file"
                      accept="application/json"
                      onChange={handleRestoreData}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => restoreInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-extrabold cursor-pointer"
                    >
                      <Icon name="upload" className="w-4 h-4 text-indigo-600" />
                      Restore
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="px-6 py-2 rounded-xl tf-brand-btn text-white text-xs font-extrabold cursor-pointer shadow-2xs"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {changePassOpen && (
          <div
            onClick={() => setChangePassOpen(false)}
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white text-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Change Password</h3>
                  <p className="text-[11px] text-slate-500">
                    Account: <strong>{safeText(currentUser?.fullName)}</strong> ({safeText(currentUser?.username)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChangePassOpen(false)}
                  aria-label="Close Change Password"
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <Icon name="x" className="w-5 h-5" />
                </button>
              </div>

              {cpError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {cpError}
                </div>
              )}
              {cpSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                  {cpSuccess}
                </div>
              )}

              <form onSubmit={handleSelfPasswordChange} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Current Password *</label>
                  <input
                    type="password"
                    required
                    value={cpCurrent}
                    onChange={(e) => setCpCurrent(e.target.value)}
                    placeholder="Enter current password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">New Password *</label>
                  <input
                    type="password"
                    required
                    value={cpNew}
                    onChange={(e) => setCpNew(e.target.value)}
                    placeholder="Minimum 4 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password *</label>
                  <input
                    type="password"
                    required
                    value={cpConfirm}
                    onChange={(e) => setCpConfirm(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setChangePassOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl tf-brand-btn text-white text-xs font-extrabold cursor-pointer shadow-xs"
                  >
                    Update Password
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppErrorBoundary>
  );
}
