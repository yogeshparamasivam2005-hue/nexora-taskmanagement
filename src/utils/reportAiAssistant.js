// Report Analytics & Voice Interaction Assistant (Web Speech API + Live Report Data)

function txt(val, fallback = '') {
  if (val === null || val === undefined) return fallback;
  return String(val);
}

function toMins(hhmm) {
  const parts = txt(hhmm).split(':');
  if (parts.length !== 2) return 0;
  return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
}

function minsToText(mins) {
  if (!mins || mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function cleanForSpeech(markdownText) {
  return txt(markdownText)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[•|]/g, ', ')
    .replace(/\n+/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\.\s*\./g, '.')
    .trim();
}

export function isSpeechRecognitionSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function isSpeechSynthesisSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.speechSynthesis && typeof window.SpeechSynthesisUtterance !== 'undefined');
}

export function stopVoiceReply() {
  try {
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel();
    }
  } catch {}
}

export function speakVoiceReply(text, { onStart, onEnd, onError } = {}) {
  if (!isSpeechSynthesisSupported()) {
    onEnd?.();
    return false;
  }
  const spoken = cleanForSpeech(text);
  if (!spoken) {
    onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(spoken);
    utterance.lang = 'en-US';
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const preferred =
      voices.find((v) => /en[-_]IN/i.test(v.lang)) ||
      voices.find((v) => /en[-_](US|GB)/i.test(v.lang));
    if (preferred) utterance.voice = preferred;
    utterance.onstart = () => onStart?.();
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onError?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onError?.();
    return false;
  }
}

export function startVoiceCapture({ onInterim, onResult, onError, onEnd } = {}) {
  if (!isSpeechRecognitionSupported()) {
    onError?.('Voice input is not supported in this browser. Please use Chrome, Edge, or Safari.');
    return null;
  }
  try {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRec();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    let finalTranscript = '';
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalTranscript += `${chunk} `;
        } else {
          interim += chunk;
        }
      }
      if (interim.trim()) onInterim?.(interim.trim());
      if (finalTranscript.trim()) {
        const text = finalTranscript.trim();
        finalTranscript = '';
        onResult?.(text);
      }
    };

    recognition.onerror = (ev) => {
      const code = ev?.error || 'unknown';
      const friendly =
        code === 'not-allowed' || code === 'service-not-allowed'
          ? 'Microphone permission was denied. Please allow microphone access to use voice questions.'
          : code === 'no-speech'
          ? 'No speech was detected. Please try speaking again.'
          : `Voice capture error (${code}).`;
      onError?.(friendly);
    };

    recognition.onend = () => {
      onEnd?.();
    };

    recognition.start();
    return recognition;
  } catch {
    onError?.('Unable to start microphone voice capture.');
    return null;
  }
}

function groupCount(items, keyFn) {
  const map = new Map();
  items.forEach((item) => {
    const key = txt(keyFn(item)).trim() || 'Unspecified';
    map.set(key, (map.get(key) || 0) + 1);
  });
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
}

function getScopedTasksForUser(tasks, currentUser) {
  const role = txt(currentUser?.role);
  if (['Admin', 'Manager', 'Team Leader'].includes(role)) return tasks;
  return tasks.filter(
    (t) =>
      t.assigneeId === currentUser?.employeeId ||
      txt(t.assigneeName).toLowerCase() === txt(currentUser?.fullName).toLowerCase()
  );
}

function getScopedEmergencyForUser(emergencyTasks, currentUser) {
  const role = txt(currentUser?.role);
  if (['Admin', 'Manager', 'Team Leader'].includes(role)) return emergencyTasks;
  return emergencyTasks.filter(
    (e) =>
      e.employeeId === currentUser?.employeeId ||
      txt(e.employeeName).toLowerCase() === txt(currentUser?.fullName).toLowerCase()
  );
}

function buildReportSummary(reportKey, data) {
  const {
    tasks,
    projects,
    clients,
    employees,
    emergencyTasks,
    reschedules,
    passwordChanges,
    isAdmin
  } = data;

  if (reportKey === 'emergency') {
    const pending = emergencyTasks.filter((e) => txt(e.approvalStatus).includes('Pending')).length;
    const approved = emergencyTasks.filter((e) => e.approvalStatus === 'Approved').length;
    const rescheduled = emergencyTasks.filter((e) => e.approvalStatus === 'Rescheduled').length;
    const inProg = emergencyTasks.filter((e) => e.workStatus === 'In Progress').length;
    const completed = emergencyTasks.filter((e) => e.workStatus !== 'In Progress').length;
    const topEmps = groupCount(emergencyTasks, (e) => e.employeeName).slice(0, 3);
    const topProjs = groupCount(emergencyTasks, (e) => e.projectName).slice(0, 3);
    const text =
      `Emergency Tasks Report Analysis (${emergencyTasks.length} logs):\n` +
      `• Approval Status: ${pending} Pending TL Approval, ${approved} Approved, ${rescheduled} Rescheduled\n` +
      `• Work Status: ${completed} Completed, ${inProg} In Progress\n` +
      `• Top Employees: ${topEmps.map(([n, c]) => `${n} (${c})`).join(', ') || 'None'}\n` +
      `• Top Projects: ${topProjs.map(([n, c]) => `${n} (${c})`).join(', ') || 'None'}`;
    return { text, speechText: cleanForSpeech(text) };
  }

  if (reportKey === 'projects' || reportKey === 'completed_projects') {
    const pool =
      reportKey === 'completed_projects'
        ? projects.filter((p) => p.status === 'Completed')
        : projects;
    const active = pool.filter((p) => p.status === 'Active').length;
    const completed = pool.filter((p) => p.status === 'Completed').length;
    const byDept = groupCount(pool, (p) => p.department);
    const byCountry = groupCount(pool, (p) => p.country);
    const text =
      `${reportKey === 'completed_projects' ? 'Completed Projects' : 'Project Delivery'} Report (${pool.length} projects):\n` +
      `• Status: ${active} Active, ${completed} Completed\n` +
      `• By Department: ${byDept.map(([d, c]) => `${d} (${c})`).join(', ') || 'None'}\n` +
      `• By Country: ${byCountry.map(([c, n]) => `${c} (${n})`).join(', ') || 'None'}`;
    return { text, speechText: cleanForSpeech(text) };
  }

  if (reportKey === 'clients') {
    const active = clients.filter((c) => c.status !== 'Inactive').length;
    const byCountry = groupCount(clients, (c) => c.country);
    const projCounts = clients
      .map((c) => ({
        name: c.name,
        count: projects.filter((p) => p.clientId === c.id || p.clientName === c.name).length
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);
    const text =
      `Client Portfolio Report (${clients.length} clients, ${active} active):\n` +
      `• Countries: ${byCountry.map(([c, n]) => `${c} (${n})`).join(', ') || 'None'}\n` +
      `• Top Clients by Projects: ${projCounts.map((x) => `${x.name} (${x.count})`).join(', ') || 'None'}`;
    return { text, speechText: cleanForSpeech(text) };
  }

  if (reportKey === 'managers' || reportKey === 'manager_level') {
    const managers = employees.filter(
      (e) =>
        txt(e.designation).toLowerCase().includes('manager') &&
        !txt(e.designation).toLowerCase().includes('team leader')
    );
    const tls = employees.filter(
      (e) =>
        txt(e.designation).toLowerCase().includes('team leader') ||
        projects.some((p) => p.projectManagerId === e.id || p.projectManagerName === e.name)
    );
    const tlLines = tls.map((tl) => {
      const cnt = projects.filter(
        (p) => p.projectManagerId === tl.id || p.projectManagerName === tl.name
      ).length;
      return `${tl.name} (${cnt} projects)`;
    });
    const text =
      `Leadership Hierarchy Report:\n` +
      `• Managers (${managers.length}): ${managers.map((m) => m.name).join(', ') || 'None'}\n` +
      `• Team Leaders (${tls.length}): ${tlLines.join(', ') || 'None'}\n` +
      `• Total Projects Covered: ${projects.length}`;
    return { text, speechText: cleanForSpeech(text) };
  }

  if (reportKey === 'employees') {
    const staff = employees.filter((e) => e.id !== 'EMPC001');
    const byDept = groupCount(staff, (e) => e.department);
    const topEmg = groupCount(emergencyTasks, (e) => e.employeeName).slice(0, 3);
    const text =
      `Employee Productivity Report (${employees.length} employees):\n` +
      `• Departments: ${byDept.map(([d, c]) => `${d} (${c})`).join(', ') || 'None'}\n` +
      `• Tasks Logged: ${tasks.length} | Emergency Logs: ${emergencyTasks.length}\n` +
      `• Most Emergency Logs: ${topEmg.map(([n, c]) => `${n} (${c})`).join(', ') || 'None'}`;
    return { text, speechText: cleanForSpeech(text) };
  }

  if (reportKey === 'rescheduled') {
    const totalAdded = reschedules.reduce((sum, r) => sum + toMins(r.additionalTime), 0);
    const text =
      `Reschedule Report (${reschedules.length} events):\n` +
      `• Total Additional Time Granted: ${minsToText(totalAdded)}\n` +
      (reschedules.length === 0
        ? '• No tasks have been rescheduled under the current filters.'
        : `• Latest: ${txt(reschedules[0]?.taskCode)} (${txt(reschedules[0]?.employeeName)})`);
    return { text, speechText: cleanForSpeech(text) };
  }

  if (reportKey === 'password_changes') {
    if (!isAdmin) {
      const msg = 'Password Change History Report is restricted to Admin users only.';
      return { text: msg, speechText: msg };
    }
    const resets = passwordChanges.filter((p) => p.actionType === 'Password Reset').length;
    const changes = passwordChanges.filter((p) => p.actionType !== 'Password Reset').length;
    const text =
      `Password Change History Report (${passwordChanges.length} audit events):\n` +
      `• Password Changes: ${changes} | Password Resets: ${resets}\n` +
      (passwordChanges[0]
        ? `• Latest Activity: ${passwordChanges[0].employeeName} on ${passwordChanges[0].date} at ${passwordChanges[0].time}`
        : '• No password changes recorded yet.');
    return { text, speechText: cleanForSpeech(text) };
  }

  // Default / Task Execution / Hub overall executive summary
  const unassigned = tasks.filter((t) => !t.assigneeId || t.status === 'Unassigned').length;
  const open = tasks.filter((t) => t.status === 'Open' || t.status === 'Assigned').length;
  const proc = tasks.filter((t) => t.status === 'Processing').length;
  const sol = tasks.filter((t) => t.status === 'Solution Provided').length;
  const closed = tasks.filter((t) => t.status === 'Close').length;
  const pendingEmg = emergencyTasks.filter((e) => txt(e.approvalStatus).includes('Pending')).length;

  const text =
    `Overall Reports & Workspace Analysis:\n` +
    `• Projects: ${projects.length} active across ${clients.length} clients and ${employees.length} staff members.\n` +
    `• Tasks: ${tasks.length} total (${unassigned} Unassigned, ${open} Assigned/Open, ${proc} Processing, ${sol} Solution Provided, ${closed} Closed).\n` +
    `• Emergency Tasks: ${emergencyTasks.length} total (${pendingEmg} Pending TL Approval).\n` +
    `• Reschedules: ${reschedules.length} logged.`;

  return { text, speechText: cleanForSpeech(text) };
}

/**
 * Analyzes live report data and generates grounded, factual replies + speech-ready text.
 */
export function analyzeReportsAndAnswer(rawQuestion, context = {}) {
  const qRaw = txt(rawQuestion).trim();
  const q = qRaw.toLowerCase();
  const activeReport = txt(context.activeReport, 'hub');
  const currentUser = context.currentUser || {};
  const isAdmin = currentUser.role === 'Admin';

  const projects = Array.isArray(context.projects) ? context.projects : [];
  const clients = Array.isArray(context.clients) ? context.clients : [];
  const employees = Array.isArray(context.employees) ? context.employees : [];
  const users = Array.isArray(context.users) ? context.users : [];
  const allTasks = getScopedTasksForUser(Array.isArray(context.tasks) ? context.tasks : [], currentUser);
  const allEmergency = getScopedEmergencyForUser(
    Array.isArray(context.emergencyTasks) ? context.emergencyTasks : [],
    currentUser
  );
  const reschedules = Array.isArray(context.reschedules) ? context.reschedules : [];
  const passwordChanges = isAdmin && Array.isArray(context.passwordChanges) ? context.passwordChanges : [];

  // Use filtered views when inside a specific report if provided
  const scopedData = {
    tasks: Array.isArray(context.filteredTasks) ? context.filteredTasks : allTasks,
    projects: Array.isArray(context.filteredProjects) ? context.filteredProjects : projects,
    clients: Array.isArray(context.filteredClients) ? context.filteredClients : clients,
    employees,
    emergencyTasks: Array.isArray(context.filteredEmergency) ? context.filteredEmergency : allEmergency,
    reschedules: Array.isArray(context.filteredReschedules) ? context.filteredReschedules : reschedules,
    passwordChanges,
    isAdmin
  };

  if (!q || q.includes('analyz') || q.includes('summari') || q.includes('summary') || q.includes('overview') || q.includes('insight') || q.includes('status of this report')) {
    return buildReportSummary(activeReport, scopedData);
  }

  // 1. Security guard for password audit
  if (q.includes('password') || q.includes('audit')) {
    return buildReportSummary('password_changes', scopedData);
  }

  // 2. Check if user asks about a specific Project by code or name
  const matchedProject = projects.find(
    (p) =>
      (p.code && q.includes(p.code.toLowerCase())) ||
      (p.name && p.name.length >= 3 && q.includes(p.name.toLowerCase()))
  );
  if (matchedProject) {
    const pTasks = allTasks.filter((t) => t.projectId === matchedProject.id);
    const pEmg = allEmergency.filter((e) => e.projectId === matchedProject.id);
    const text =
      `Project Analysis — ${matchedProject.code} (${matchedProject.name}):\n` +
      `• Client: ${txt(matchedProject.clientName, '—')} (${txt(matchedProject.country)})\n` +
      `• Department: ${txt(matchedProject.department)} | Status: ${txt(matchedProject.status)}\n` +
      `• Manager: ${txt(matchedProject.managerName, '—')} | Team Leader: ${txt(matchedProject.projectManagerName, '—')}\n` +
      `• Timeline: ${txt(matchedProject.startDate, '—')} to ${txt(matchedProject.endDate, '—')}\n` +
      `• Tasks: ${pTasks.length} regular task(s) | ${pEmg.length} emergency log(s)`;
    return { text, speechText: cleanForSpeech(text) };
  }

  // 3. Check if user asks about a specific Client
  const matchedClient = clients.find(
    (c) => c.name && c.name.length >= 3 && q.includes(c.name.toLowerCase())
  );
  if (matchedClient) {
    const cProjs = projects.filter((p) => p.clientId === matchedClient.id || p.clientName === matchedClient.name);
    const projIds = new Set(cProjs.map((p) => p.id));
    const cTasks = allTasks.filter((t) => projIds.has(t.projectId));
    const cEmg = allEmergency.filter((e) => projIds.has(e.projectId));
    const text =
      `Client Report — ${matchedClient.name} (${txt(matchedClient.country)}):\n` +
      `• Contact: ${txt(matchedClient.contactPerson, '—')} | Status: ${txt(matchedClient.status)}\n` +
      `• Projects (${cProjs.length}): ${cProjs.map((p) => `${p.code} ${p.name}`).join(', ') || 'None'}\n` +
      `• Activity: ${cTasks.length} task(s) and ${cEmg.length} emergency log(s)`;
    return { text, speechText: cleanForSpeech(text) };
  }

  // 4. Check if user asks about a specific Employee / Manager / Team Leader
  const matchedEmp = employees.find((e) => {
    const name = txt(e.name).toLowerCase();
    const first = name.split(' ')[0];
    return q.includes(name) || (first.length >= 4 && q.includes(first));
  });
  if (matchedEmp) {
    const empTasks = allTasks.filter(
      (t) => t.assigneeId === matchedEmp.id || txt(t.assigneeName).toLowerCase() === txt(matchedEmp.name).toLowerCase()
    );
    const empEmg = allEmergency.filter(
      (e) => e.employeeId === matchedEmp.id || txt(e.employeeName).toLowerCase() === txt(matchedEmp.name).toLowerCase()
    );
    const tlProjects = projects.filter(
      (p) => p.projectManagerId === matchedEmp.id || txt(p.projectManagerName).toLowerCase() === txt(matchedEmp.name).toLowerCase()
    );
    const mgrProjects = projects.filter(
      (p) => p.managerId === matchedEmp.id || txt(p.managerName).toLowerCase() === txt(matchedEmp.name).toLowerCase()
    );
    const expM = empTasks.reduce((s, t) => s + toMins(t.expectedTime), 0);
    const doneM = empTasks.reduce((s, t) => s + toMins(t.workDoneTime), 0);
    const text =
      `Staff Report — ${matchedEmp.name} (${matchedEmp.code}):\n` +
      `• Designation: ${txt(matchedEmp.designation)} | Department: ${txt(matchedEmp.department)}\n` +
      (mgrProjects.length > 0 ? `• Manager On: ${mgrProjects.length} project(s)\n` : '') +
      (tlProjects.length > 0 ? `• Team Leader On (${tlProjects.length}): ${tlProjects.map((p) => p.name).join(', ')}\n` : '') +
      `• Tasks: ${empTasks.length} (${empTasks.filter((t) => t.status === 'Close').length} closed) | Expected: ${minsToText(expM)} | Logged: ${minsToText(doneM)}\n` +
      `• Emergency Logs: ${empEmg.length} (${empEmg.filter((e) => txt(e.approvalStatus).includes('Pending')).length} pending TL approval)`;
    return { text, speechText: cleanForSpeech(text) };
  }

  // 5. Manager / Team Leader / Hierarchy queries
  if (q.includes('manager') || q.includes('team leader') || q.includes('tl') || q.includes('hierarchy') || q.includes('leadership')) {
    return buildReportSummary('manager_level', scopedData);
  }

  // 6. Emergency / Urgent / Approval queries
  if (q.includes('emergency') || q.includes('approval') || q.includes('urgent') || q.includes('emr')) {
    return buildReportSummary('emergency', scopedData);
  }

  // 7. Time / Overtime / SLA / Performance / Work Done queries
  if (q.includes('time') || q.includes('expected') || q.includes('work done') || q.includes('hour') || q.includes('overtime') || q.includes('sla') || q.includes('productiv')) {
    const expMins = scopedData.tasks.reduce((sum, t) => sum + toMins(t.expectedTime), 0);
    const workMins = scopedData.tasks.reduce((sum, t) => sum + toMins(t.workDoneTime), 0);
    const emgMins = scopedData.emergencyTasks.reduce((sum, e) => {
      const diff = toMins(e.endTime) - toMins(e.startTime);
      return sum + (diff > 0 ? diff : 0);
    }, 0);
    const topEmgWorkers = groupCount(scopedData.emergencyTasks, (e) => e.employeeName).slice(0, 3);
    const text =
      `Time & Productivity Analysis:\n` +
      `• Regular Tasks (${scopedData.tasks.length}): Expected ${minsToText(expMins)} vs Work Done ${minsToText(workMins)}\n` +
      `• Emergency Work (${scopedData.emergencyTasks.length} logs): Logged ${minsToText(emgMins)}\n` +
      `• Most Active in Emergency Logs: ${topEmgWorkers.map(([n, c]) => `${n} (${c})`).join(', ') || 'None'}`;
    return { text, speechText: cleanForSpeech(text) };
  }

  // 8. Reschedule queries
  if (q.includes('reschedul') || q.includes('delay') || q.includes('extension')) {
    return buildReportSummary('rescheduled', scopedData);
  }

  // 9. Country / Department / Client / Project distribution queries
  if (q.includes('country') || q.includes('oman') || q.includes('india')) {
    const omanProjs = projects.filter((p) => txt(p.country).toLowerCase() === 'oman');
    const indiaProjs = projects.filter((p) => txt(p.country).toLowerCase() === 'india');
    const text =
      `Country Distribution:\n` +
      `• India: ${indiaProjs.length} project(s) (${indiaProjs.map((p) => p.name).slice(0, 5).join(', ')}${indiaProjs.length > 5 ? ', ...' : ''})\n` +
      `• Oman: ${omanProjs.length} project(s) (${omanProjs.map((p) => p.name).join(', ') || 'None'})`;
    return { text, speechText: cleanForSpeech(text) };
  }

  if (q.includes('project')) {
    return buildReportSummary('projects', scopedData);
  }

  if (q.includes('client')) {
    return buildReportSummary('clients', scopedData);
  }

  if (q.includes('employee') || q.includes('staff') || q.includes('member') || q.includes('team')) {
    return buildReportSummary('employees', scopedData);
  }

  if (q.includes('user')) {
    const roles = groupCount(users, (u) => u.role);
    const text = `User Accounts (${users.length} total): ${roles.map(([r, c]) => `${r}: ${c}`).join(', ')}.`;
    return { text, speechText: cleanForSpeech(text) };
  }

  if (q.includes('unassigned') || q.includes('task') || q.includes('open') || q.includes('close')) {
    return buildReportSummary('tasks', scopedData);
  }

  // Fallback: comprehensive contextual summary of current report + overall workspace
  return buildReportSummary(activeReport, scopedData);
}
