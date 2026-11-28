import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, CircleHelp,
  ClipboardList, Download, FileImage, GraduationCap, LayoutDashboard, LockKeyhole,
  LogOut, Menu, Plus, Search, ShieldCheck, Sparkles, Users, X, Eye, EyeOff,
  BookMarked, ChartNoAxesCombined, UploadCloud, UserPlus, FileSpreadsheet,
} from 'lucide-react';
import { apiRequest } from './lib/api';

const CATEGORY_LIST = ['Activity', 'Performance', 'Quiz', 'Exam'];
const ROLE_LABELS = { student: 'Student', teacher: 'Teacher', staff: 'Staff moderator' };

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'U';
}


function csvCell(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(rows, filename) {
  const columns = ['Student', 'Subject', 'Activity', 'Category', 'Score', 'Maximum score', 'Percentage', 'Date submitted', 'Evidence path'];
  const body = rows.map((row) => [
    row.studentName, row.subjectName, row.activity_title, row.category,
    row.score, row.max_score, `${((Number(row.score) / Number(row.max_score)) * 100).toFixed(2)}%`,
    formatDate(row.created_at), row.evidence_path,
  ].map(csvCell).join(','));
  const csv = [columns.map(csvCell).join(','), ...body].join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function Notice({ type = 'info', children, onClose }) {
  if (!children) return null;
  return <div className={`notice notice-${type}`} role="status">
    <span>{children}</span>
    {onClose && <button className="icon-button notice-close" onClick={onClose} aria-label="Dismiss"><X size={16} /></button>}
  </div>;
}

function LoginScreen({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      onLogin?.(result.user);
    } catch (loginError) {
      setError(loginError.message || 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="login-shell">
    <div className="login-left">
      <div className="brand brand-light"><span className="brand-mark"><GraduationCap size={23} /></span><span>ClassTrack</span></div>
      <div className="login-copy">
        <div className="eyebrow light-eyebrow"><Sparkles size={14} /> YOUR SCHOOL, ORGANIZED</div>
        <h1>Every score.<br /><span>One place.</span></h1>
        <p>A simple space for students to record their progress and for teachers to keep every class on track.</p>
        <div className="login-feature-list">
          <div><span className="feature-icon"><BookOpen size={17} /></span><span>All your subjects in one dashboard</span></div>
          <div><span className="feature-icon"><FileImage size={17} /></span><span>Evidence attached to every submission</span></div>
          <div><span className="feature-icon"><FileSpreadsheet size={17} /></span><span>Teacher-ready CSV reports</span></div>
        </div>
      </div>
      <div className="login-footnote">A better way to keep learning visible.</div>
    </div>
    <div className="login-right">
      <form className="login-card" onSubmit={submit}>
        <div className="mobile-brand brand"><span className="brand-mark"><GraduationCap size={21} /></span><span>ClassTrack</span></div>
        <div className="login-heading">
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Sign in to your account</h2>
          <p>Use the account provided by your school.</p>
        </div>
        {error && <Notice type="error">{error}</Notice>}
        <label className="field-label" htmlFor="email">Email address</label>
        <input id="email" className="input" type="email" autoComplete="username" placeholder="you@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label className="field-label" htmlFor="password">Password</label>
        <div className="password-wrap">
          <input id="password" className="input" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
        </div>
        <button className="btn btn-primary btn-wide login-submit" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} /></button>
        <div className="login-security"><LockKeyhole size={14} /> Your records are private and protected by your account.</div>
      </form>
      <div className="login-copyright">ClassTrack · School Score Portal</div>
    </div>
  </div>;
}

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [globalSuccess, setGlobalSuccess] = useState('');
  const [mobileNav, setMobileNav] = useState(false);
  const [activeView, setActiveView] = useState('overview');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [search, setSearch] = useState('');
  const [filterSubject, setFilterSubject] = useState('all');
  const [reloadKey, setReloadKey] = useState(0);
  const [subjects, setSubjects] = useState([]);
  const [scores, setScores] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [enrollments, setEnrollments] = useState([]);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setDataLoading(true);
    setGlobalError('');
    try {
      const data = await apiRequest('/api/data');
      setSubjects(data.subjects ?? []);
      setScores(data.scores ?? []);
      setProfiles(data.profiles ?? []);
      setEnrollments(data.enrollments ?? []);
    } catch (error) {
      setGlobalError(error.message || 'Unable to load your school data.');
    } finally {
      setDataLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    let mounted = true;
    apiRequest('/api/me')
      .then(({ user }) => {
        if (!mounted) return;
        setSession({ user });
        setProfile(user);
        setActiveView('overview');
      })
      .catch((error) => {
        if (mounted && !error.message?.includes('sign in')) setGlobalError(error.message);
      })
      .finally(() => { if (mounted) setAuthLoading(false); });
    return () => { mounted = false; };
  }, []);

  useEffect(() => { if (profile) loadData(); }, [profile, reloadKey, loadData]);

  const peopleById = useMemo(() => Object.fromEntries(profiles.map((person) => [person.id, person])), [profiles]);
  const subjectsById = useMemo(() => Object.fromEntries(subjects.map((subject) => [subject.id, subject])), [subjects]);
  const teacherSubjects = useMemo(() => profile?.role === 'teacher' ? subjects.filter((s) => s.teacher_id === profile.id) : subjects, [subjects, profile]);
  const visibleSubjects = teacherSubjects;
  const selectedSubject = subjectsById[selectedSubjectId] ?? null;
  const visibleScores = useMemo(() => {
    let result = scores;
    if (filterSubject !== 'all') result = result.filter((entry) => entry.subject_id === filterSubject);
    if (search.trim()) {
      const term = search.toLowerCase();
      result = result.filter((entry) => {
        const studentName = peopleById[entry.student_id]?.full_name ?? '';
        const subjectName = subjectsById[entry.subject_id]?.name ?? '';
        return [studentName, subjectName, entry.activity_title, entry.category].some((value) => value.toLowerCase().includes(term));
      });
    }
    return result;
  }, [scores, filterSubject, search, peopleById, subjectsById]);

  const refresh = () => setReloadKey((key) => key + 1);
  const notifySuccess = (message) => {
    setGlobalSuccess(message);
    setGlobalError('');
    window.setTimeout(() => setGlobalSuccess(''), 4500);
  };
  const logout = async () => {
    try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch { /* clear local view even if the network is unavailable */ }
    setProfile(null);
    setSession(null);
    setSubjects([]); setScores([]); setProfiles([]); setEnrollments([]);
  };

  if (authLoading) return <div className="loading-screen"><div className="loader" /><span>Loading ClassTrack…</span></div>;
  if (!session || !profile) return <LoginScreen onLogin={(user) => { setSession({ user }); setProfile(user); setActiveView('overview'); }} />;

  const role = profile.role;
  const navItems = role === 'student'
    ? [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'subjects', label: 'My subjects', icon: BookOpen }]
    : role === 'teacher'
      ? [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'subjects', label: 'My subjects', icon: BookOpen }, { id: 'students', label: 'Students', icon: Users }, { id: 'reports', label: 'Score reports', icon: ChartNoAxesCombined }]
      : [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'accounts', label: 'Accounts', icon: Users }, { id: 'subjects', label: 'All subjects', icon: BookOpen }, { id: 'reports', label: 'All score records', icon: ChartNoAxesCombined }];

  const goToSubject = (id) => { setSelectedSubjectId(id); setActiveView('subject-detail'); };
  const renderMain = () => {
    if (activeView === 'subject-detail' && selectedSubject) {
      return <SubjectDetail
        key={selectedSubject.id}
        subject={selectedSubject}
        role={role}
        profile={profile}
        scores={scores.filter((entry) => entry.subject_id === selectedSubject.id)}
        peopleById={peopleById}
        onBack={() => setActiveView(role === 'student' ? 'subjects' : 'subjects')}
        onSaved={() => { refresh(); notifySuccess('Your score and evidence were saved.'); }}
      />;
    }
    if (role === 'student') {
      if (activeView === 'subjects') return <StudentSubjects subjects={subjects} scores={scores} onOpen={goToSubject} loading={dataLoading} />;
      return <StudentOverview profile={profile} subjects={subjects} scores={scores} peopleById={peopleById} onOpenSubjects={() => setActiveView('subjects')} onOpen={goToSubject} loading={dataLoading} />;
    }
    if (role === 'teacher') {
      if (activeView === 'subjects') return <TeacherSubjects subjects={visibleSubjects} enrollments={enrollments} onOpen={goToSubject} onCreated={(subject) => { refresh(); setSelectedSubjectId(subject.id); notifySuccess('Subject created.'); }} />;
      if (activeView === 'students') return <TeacherStudents subjects={visibleSubjects} enrollments={enrollments} peopleById={peopleById} onCreated={() => { refresh(); notifySuccess('Student account created and enrolled.'); }} />;
      if (activeView === 'reports') return <ReportsPage scores={visibleScores} subjects={visibleSubjects} peopleById={peopleById} subjectsById={subjectsById} filterSubject={filterSubject} setFilterSubject={setFilterSubject} search={search} setSearch={setSearch} title="Score reports" />;
      return <TeacherOverview profile={profile} subjects={visibleSubjects} scores={scores} enrollments={enrollments} peopleById={peopleById} onGo={setActiveView} onOpen={goToSubject} loading={dataLoading} />;
    }
    if (activeView === 'accounts') return <StaffAccounts profiles={profiles} onCreated={() => { refresh(); notifySuccess('Teacher account created.'); }} />;
    if (activeView === 'subjects') return <StaffSubjects subjects={subjects} peopleById={peopleById} onOpen={goToSubject} />;
    if (activeView === 'reports') return <ReportsPage scores={visibleScores} subjects={subjects} peopleById={peopleById} subjectsById={subjectsById} filterSubject={filterSubject} setFilterSubject={setFilterSubject} search={search} setSearch={setSearch} title="All score records" />;
    return <StaffOverview profile={profile} profiles={profiles} subjects={subjects} scores={scores} onGo={setActiveView} loading={dataLoading} />;
  };

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="sidebar-top">
        <div className="brand"><span className="brand-mark"><GraduationCap size={22} /></span><span>ClassTrack</span></div>
        <button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close navigation"><X size={19} /></button>
      </div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="side-nav">
        {navItems.map((item) => <button key={item.id} className={`nav-link ${activeView === item.id || (activeView === 'subject-detail' && item.id === 'subjects') ? 'nav-link-active' : ''}`} onClick={() => { setActiveView(item.id); setSelectedSubjectId(''); setMobileNav(false); }}>
          <item.icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.id === 'subjects' && <ChevronDown className="nav-chevron" size={14} />}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="privacy-note"><ShieldCheck size={17} /><div><strong>Private by default</strong><span>{role === 'student' ? 'Only you can see your scores.' : role === 'teacher' ? 'You see records for your subjects.' : 'Staff access is restricted.'}</span></div></div>
        <div className="sidebar-profile">
          <div className="avatar">{initials(profile.full_name)}</div>
          <div className="profile-text"><strong>{profile.full_name}</strong><span>{ROLE_LABELS[role]}</span></div>
          <button className="icon-button logout-button" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
        </div>
      </div>
    </aside>
    {mobileNav && <button className="nav-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation overlay" />}
    <main className="main-area">
      <header className="topbar">
        <div className="topbar-left">
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><span className="crumb-sep">/</span><strong>{activeView === 'subject-detail' ? selectedSubject?.name : navItems.find((item) => item.id === activeView)?.label ?? 'Overview'}</strong></div>
        </div>
        <div className="topbar-right"><span className="today-label"><span className="live-dot" /> School portal</span><div className="avatar avatar-small">{initials(profile.full_name)}</div></div>
      </header>
      <div className="page-content">
        {globalError && <Notice type="error" onClose={() => setGlobalError('')}>{globalError}</Notice>}
        {globalSuccess && <Notice type="success" onClose={() => setGlobalSuccess('')}>{globalSuccess}</Notice>}
        {renderMain()}
        <footer className="app-footer"><span>© {new Date().getFullYear()} ClassTrack</span><span><LockKeyhole size={12} /> Your learning records stay private</span></footer>
      </div>
    </main>
  </div>;
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}

function StatCard({ label, value, hint, icon: Icon, tone = 'indigo' }) {
  return <div className="stat-card"><div className={`stat-icon stat-${tone}`}><Icon size={19} /></div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-hint">{hint}</div></div>;
}

function SubjectCard({ subject, scoreCount, teacher, onClick, studentsCount }) {
  return <button className="subject-card" onClick={onClick}>
    <div className="subject-card-top"><span className="subject-icon"><BookMarked size={19} /></span><span className="subject-code">{subject.code}</span></div>
    <h3>{subject.name}</h3>
    <p>{teacher ? `Teacher · ${teacher}` : `${scoreCount} ${scoreCount === 1 ? 'record' : 'records'} logged`}</p>
    <div className="subject-card-bottom"><span>{studentsCount !== undefined ? `${studentsCount} students` : `${scoreCount} score records`}</span><span className="round-arrow"><ArrowRight size={16} /></span></div>
  </button>;
}

function EmptyState({ icon: Icon = BookOpen, title, detail, action }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={24} /></div><h3>{title}</h3><p>{detail}</p>{action}</div>;
}

function StudentOverview({ profile, subjects, scores, peopleById, onOpenSubjects, onOpen, loading }) {
  const recent = scores.slice(0, 4);
  const average = scores.length ? scores.reduce((sum, item) => sum + (Number(item.score) / Number(item.max_score)) * 100, 0) / scores.length : 0;
  return <>
    <PageHeading eyebrow="STUDENT DASHBOARD" title={`Hello, ${profile.full_name.split(' ')[0]}!`} description="Here’s a look at your subjects and the scores you’ve recorded." action={<button className="btn btn-primary" onClick={onOpenSubjects}><BookOpen size={16} /> View subjects</button>} />
    <div className="stats-grid">
      <StatCard label="My subjects" value={subjects.length} hint="Subjects assigned to you" icon={BookOpen} />
      <StatCard label="Score records" value={scores.length} hint="Entries you have submitted" icon={ClipboardList} tone="blue" />
      <StatCard label="Average score" value={scores.length ? `${average.toFixed(1)}%` : '—'} hint="Across your recorded scores" icon={ChartNoAxesCombined} tone="green" />
    </div>
    <div className="section-header"><div><h2>Your subjects</h2><p>Open a subject to view history or add a new score.</p></div><button className="text-button" onClick={onOpenSubjects}>See all <ArrowRight size={15} /></button></div>
    {loading ? <div className="loading-inline"><div className="loader small-loader" /> Loading subjects…</div> : subjects.length ? <div className="subject-grid">{subjects.slice(0, 3).map((subject) => <SubjectCard key={subject.id} subject={subject} scoreCount={scores.filter((s) => s.subject_id === subject.id).length} teacher={peopleById[subject.teacher_id]?.full_name} onClick={() => onOpen(subject.id)} />)}</div> : <EmptyState icon={BookOpen} title="No subjects assigned yet" detail="Your teacher will add subjects to your account. Once enrolled, they will appear here." />}
    <div className="section-header recent-header"><div><h2>Recent score records</h2><p>Your latest submitted activities, quizzes, and exams.</p></div></div>
    <ScoreTable scores={recent} role="student" peopleById={peopleById} subjectsById={Object.fromEntries(subjects.map((s) => [s.id, s]))} compact />
  </>;
}

function StudentSubjects({ subjects, scores, onOpen, loading }) {
  return <>
    <PageHeading eyebrow="MY LEARNING" title="My subjects" description="These are the subjects your teacher has assigned to you. Select one to manage your score records." />
    {loading ? <div className="loading-inline"><div className="loader small-loader" /> Loading subjects…</div> : subjects.length ? <div className="subject-grid subject-grid-large">{subjects.map((subject) => <SubjectCard key={subject.id} subject={subject} scoreCount={scores.filter((s) => s.subject_id === subject.id).length} onClick={() => onOpen(subject.id)} />)}</div> : <EmptyState icon={BookOpen} title="No subjects yet" detail="Ask your teacher to add your account to a subject. You’ll see it here when you’re enrolled." />}
  </>;
}

function SubjectDetail({ subject, role, profile, scores, peopleById, onBack, onSaved }) {
  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState('Activity');
  const [title, setTitle] = useState('');
  const [score, setScore] = useState('');
  const [maxScore, setMaxScore] = useState('100');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    const numericScore = Number(score);
    const numericMax = Number(maxScore);
    if (!title.trim()) return setError('Enter the activity, performance, quiz, or exam name.');
    if (!Number.isFinite(numericScore) || !Number.isFinite(numericMax) || numericMax <= 0 || numericScore < 0 || numericScore > numericMax) return setError('Enter a valid score. Your score cannot be higher than the maximum score.');
    if (!file) return setError('Please attach a photo as evidence for this score.');
    if (!file.type.startsWith('image/')) return setError('Evidence must be an image file.');
    if (file.size > 5 * 1024 * 1024) return setError('The image must be 5 MB or smaller.');
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append('subjectId', subject.id);
      formData.append('category', category);
      formData.append('activityTitle', title.trim());
      formData.append('score', String(numericScore));
      formData.append('maxScore', String(numericMax));
      formData.append('notes', notes.trim());
      formData.append('evidence', file);
      await apiRequest('/api/scores', { method: 'POST', body: formData });
      setTitle(''); setScore(''); setMaxScore('100'); setNotes(''); setFile(null); setShowForm(false);
      const fileInput = document.getElementById('evidence-file');
      if (fileInput) fileInput.value = '';
      onSaved();
    } catch (submissionError) {
      setError(submissionError.message || 'Your score could not be saved.');
    } finally { setBusy(false); }
  };

  const openEvidence = (entry) => {
    window.open(`/api/evidence/${encodeURIComponent(entry.id)}`, '_blank', 'noopener,noreferrer');
  };

  return <>
    <button className="back-button" onClick={onBack}><ArrowLeft size={16} /> Back to subjects</button>
    <PageHeading eyebrow="SUBJECT RECORDS" title={subject.name} description={`${subject.code} · ${scores.length} ${scores.length === 1 ? 'score record' : 'score records'} saved`} action={role === 'student' ? <button className="btn btn-primary" onClick={() => setShowForm((value) => !value)}>{showForm ? <X size={16} /> : <Plus size={16} />}{showForm ? 'Close form' : 'Add score'}</button> : null} />
    {error && (!showForm || role !== 'student') && <Notice type="error">{error}</Notice>}
    {role === 'student' && showForm && <form className="panel score-form-panel" onSubmit={submit}>
      <div className="panel-heading"><div><h2>Record a new score</h2><p>Add the result and upload a photo of your work or score sheet.</p></div><span className="required-note">* Required</span></div>
      {error && <Notice type="error">{error}</Notice>}
      <div className="form-grid">
        <div className="form-field"><label className="field-label">Record type <span>*</span></label><select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORY_LIST.map((item) => <option key={item}>{item}</option>)}</select></div>
        <div className="form-field form-field-wide"><label className="field-label">Activity / assessment name <span>*</span></label><input className="input" placeholder="e.g. Chapter 3 Worksheet" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required /></div>
        <div className="form-field"><label className="field-label">Your score <span>*</span></label><input className="input" type="number" min="0" step="0.01" placeholder="e.g. 18" value={score} onChange={(e) => setScore(e.target.value)} required /></div>
        <div className="form-field"><label className="field-label">Maximum score <span>*</span></label><input className="input" type="number" min="0.01" step="0.01" placeholder="e.g. 20" value={maxScore} onChange={(e) => setMaxScore(e.target.value)} required /></div>
        <div className="form-field form-field-wide"><label className="field-label">Notes <span className="optional-label">Optional</span></label><textarea className="input textarea" rows="2" placeholder="Add a short note about this submission…" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></div>
        <div className="form-field form-field-wide"><label className="field-label">Photo evidence <span>*</span></label><label className={`upload-zone ${file ? 'upload-zone-filled' : ''}`} htmlFor="evidence-file"><span className="upload-icon"><UploadCloud size={21} /></span><span className="upload-copy"><strong>{file ? file.name : 'Choose a photo to upload'}</strong><small>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · Click to change` : 'JPG, PNG, WEBP or GIF · Maximum 5 MB'}</small></span><span className="upload-action">Browse files</span><input id="evidence-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label></div>
      </div>
      <div className="form-footer"><span className="muted-small"><LockKeyhole size={13} /> Only you and authorized school staff can view this record.</span><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save score record'} <Check size={16} /></button></div>
    </form>}
    <div className="section-header history-heading"><div><h2>Score history</h2><p>Your previous records for this subject.</p></div><span className="record-count">{scores.length} records</span></div>
    {scores.length ? <div className="history-list">{scores.map((entry) => <div className="history-card" key={entry.id}>
      <div className={`category-mark category-${entry.category.toLowerCase()}`}>{entry.category === 'Exam' ? <ClipboardList size={18} /> : entry.category === 'Quiz' ? <FileSpreadsheet size={18} /> : entry.category === 'Performance' ? <Activity size={18} /> : <BookOpen size={18} />}</div>
      <div className="history-main"><div className="history-title-row"><h3>{entry.activity_title}</h3><span className={`category-pill pill-${entry.category.toLowerCase()}`}>{entry.category}</span></div><p>{formatDate(entry.created_at)}{entry.notes ? ` · ${entry.notes}` : ''}</p>{role !== 'student' && <span className="student-name">{peopleById[entry.student_id]?.full_name ?? 'Student'}</span>}</div>
      <div className="history-score"><strong>{Number(entry.score)}<span> / {Number(entry.max_score)}</span></strong><small>{((Number(entry.score) / Number(entry.max_score)) * 100).toFixed(1)}%</small></div>
      <button className="evidence-button" onClick={() => openEvidence(entry)}><FileImage size={15} /> Evidence</button>
    </div>)}</div> : <EmptyState icon={ClipboardList} title="No score records yet" detail={role === 'student' ? 'Use “Add score” to submit your first activity, performance, quiz, or exam result.' : 'No students have submitted scores for this subject yet.'} action={role === 'student' ? <button className="btn btn-secondary" onClick={() => setShowForm(true)}><Plus size={15} /> Add your first score</button> : null} />}
  </>;
}

function ScoreTable({ scores, role, peopleById, subjectsById, compact = false }) {
  const [evidenceError, setEvidenceError] = useState('');
  const openEvidence = (entry) => {
    window.open(`/api/evidence/${encodeURIComponent(entry.id)}`, '_blank', 'noopener,noreferrer');
  };
  if (!scores.length) return <EmptyState icon={ClipboardList} title="Nothing to show yet" detail="Score records will appear here after a student submits one." />;
  return <div className="table-panel"><Notice type="error">{evidenceError}</Notice><div className="table-wrap"><table className="data-table"><thead><tr>{role !== 'student' && <th>Student</th>}<th>Activity</th><th>Subject</th><th>Type</th><th>Score</th><th>Date</th><th></th></tr></thead><tbody>{scores.map((entry) => <tr key={entry.id}>
    {role !== 'student' && <td><div className="student-cell"><div className="avatar avatar-xs">{initials(peopleById[entry.student_id]?.full_name)}</div><span>{peopleById[entry.student_id]?.full_name ?? 'Student'}</span></div></td>}
    <td><strong className="table-primary">{entry.activity_title}</strong></td><td>{subjectsById[entry.subject_id]?.name ?? '—'}</td><td><span className={`category-pill pill-${entry.category.toLowerCase()}`}>{entry.category}</span></td><td><strong>{Number(entry.score)} / {Number(entry.max_score)}</strong></td><td className="date-cell">{formatDate(entry.created_at)}</td><td><button className="table-icon-action" title="View evidence" onClick={() => openEvidence(entry)}><FileImage size={16} /></button></td>
  </tr>)}</tbody></table></div>{compact && scores.length >= 4 && <div className="table-bottom-hint">Showing the latest records</div>}</div>;
}

function TeacherOverview({ profile, subjects, scores, enrollments, peopleById, onGo, onOpen, loading }) {
  const subjectIds = new Set(subjects.map((s) => s.id));
  const ownScores = scores.filter((entry) => subjectIds.has(entry.subject_id));
  const ownEnrollments = enrollments.filter((e) => subjectIds.has(e.subject_id));
  const uniqueStudents = new Set(ownEnrollments.map((e) => e.student_id));
  const recent = ownScores.slice(0, 5);
  return <>
    <PageHeading eyebrow="TEACHER DASHBOARD" title={`Welcome, ${profile.full_name.split(' ')[0]}`} description="Manage your subjects, keep track of student progress, and export your class records." action={<button className="btn btn-primary" onClick={() => onGo('students')}><UserPlus size={16} /> Add student</button>} />
    <div className="stats-grid"><StatCard label="My subjects" value={subjects.length} hint="Subjects you manage" icon={BookOpen} /><StatCard label="Students enrolled" value={uniqueStudents.size} hint="Across your subjects" icon={Users} tone="blue" /><StatCard label="Score submissions" value={ownScores.length} hint="Records from your students" icon={ClipboardList} tone="green" /></div>
    <div className="section-header"><div><h2>Your subjects</h2><p>Open a subject to view its roster and score history.</p></div><button className="text-button" onClick={() => onGo('subjects')}>Manage subjects <ArrowRight size={15} /></button></div>
    {loading ? <div className="loading-inline"><div className="loader small-loader" /> Loading your classes…</div> : subjects.length ? <div className="subject-grid">{subjects.slice(0, 3).map((subject) => <SubjectCard key={subject.id} subject={subject} scoreCount={ownScores.filter((s) => s.subject_id === subject.id).length} studentsCount={ownEnrollments.filter((e) => e.subject_id === subject.id).length} onClick={() => onOpen(subject.id)} />)}</div> : <EmptyState icon={BookOpen} title="Create your first subject" detail="Add a subject, then create student accounts and enroll them in your class." action={<button className="btn btn-primary" onClick={() => onGo('subjects')}><Plus size={16} /> Create subject</button>} />}
    <div className="section-header recent-header"><div><h2>Latest submissions</h2><p>Recent score records from students in your subjects.</p></div><button className="text-button" onClick={() => onGo('reports')}>View reports <ArrowRight size={15} /></button></div>
    <ScoreTable scores={recent} role="teacher" peopleById={peopleById} subjectsById={Object.fromEntries(subjects.map((s) => [s.id, s]))} compact />
  </>;
}

function TeacherSubjects({ subjects, enrollments, onOpen, onCreated }) {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { subject } = await apiRequest('/api/subjects', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), code: code.trim().toUpperCase() }),
      });
      setName(''); setCode(''); setShowCreate(false); onCreated(subject);
    } catch (insertError) {
      setError(insertError.message || 'Unable to create this subject.');
    } finally { setBusy(false); }
  };
  return <>
    <PageHeading eyebrow="CLASS MANAGEMENT" title="My subjects" description="Create a subject and open it to manage the students enrolled in your class." action={<button className="btn btn-primary" onClick={() => setShowCreate((value) => !value)}><Plus size={16} /> Create subject</button>} />
    {showCreate && <form className="panel inline-create-form" onSubmit={submit}><div className="panel-heading"><div><h2>New subject</h2><p>Give your class a clear name and a short code.</p></div><button type="button" className="icon-button" onClick={() => setShowCreate(false)}><X size={18} /></button></div>{error && <Notice type="error">{error}</Notice>}<div className="form-grid"><div className="form-field form-field-wide"><label className="field-label">Subject name</label><input className="input" placeholder="e.g. General Mathematics" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></div><div className="form-field"><label className="field-label">Subject code</label><input className="input" placeholder="e.g. MATH-10" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={20} /></div></div><div className="form-footer"><span className="muted-small">Students can only see subjects they are enrolled in.</span><button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create subject'} <Check size={15} /></button></div></form>}
    {subjects.length ? <div className="subject-grid subject-grid-large">{subjects.map((subject) => <SubjectCard key={subject.id} subject={subject} scoreCount={enrollments.filter((e) => e.subject_id === subject.id).length} studentsCount={enrollments.filter((e) => e.subject_id === subject.id).length} onClick={() => onOpen(subject.id)} />)}</div> : <EmptyState icon={BookOpen} title="No subjects created" detail="Create your first subject to start organizing student score records." action={<button className="btn btn-primary" onClick={() => setShowCreate(true)}><Plus size={16} /> Create subject</button>} />}
  </>;
}

function AccountForm({ role, subjects = [], onCreated, title = 'Create student account', description = 'The student can sign in using the credentials you provide.', requireSubject = false }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => { if (!subjectId && subjects[0]?.id) setSubjectId(subjects[0].id); }, [subjects, subjectId]);

  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const data = await apiRequest('/api/accounts', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, password, role, subjectId: subjectId || null }),
      });
      setFullName(''); setEmail(''); setPassword('');
      onCreated?.(data.user);
    } catch (functionError) {
      setError(functionError.message || 'Unable to create this account.');
    } finally { setBusy(false); }
  };

  return <form className="panel account-form" onSubmit={submit}>
    <div className="panel-heading"><div><h2>{title}</h2><p>{description}</p></div><span className="panel-icon"><UserPlus size={18} /></span></div>
    {error && <Notice type="error">{error}</Notice>}
    <div className="form-grid">
      <div className="form-field form-field-wide"><label className="field-label">Full name <span>*</span></label><input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Student's full name" required minLength={2} maxLength={100} /></div>
      <div className="form-field form-field-wide"><label className="field-label">Email address <span>*</span></label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="student@school.edu" required /></div>
      <div className="form-field form-field-wide"><label className="field-label">Temporary password <span>*</span></label><div className="password-wrap"><input className="input" type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required /><button type="button" className="password-toggle" onClick={() => setShowPassword((v) => !v)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></div>
      {(role === 'student' && subjects.length > 0) && <div className="form-field form-field-wide"><label className="field-label">Add to subject {requireSubject && <span>*</span>}</label><select className="input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required={requireSubject}><option value="">Choose a subject (optional)</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name} · {subject.code}</option>)}</select></div>}
      {role === 'student' && subjects.length === 0 && <div className="form-field form-field-wide"><div className="helper-box"><CircleHelp size={16} /> Create a subject first before enrolling students.</div></div>}
    </div>
    <div className="form-footer"><span className="muted-small"><ShieldCheck size={14} /> Account is created by an authorized school user.</span><button className="btn btn-primary" disabled={busy || (requireSubject && !subjectId) || (role === 'student' && subjects.length === 0)}>{busy ? 'Creating account…' : 'Create account'} <ArrowRight size={16} /></button></div>
  </form>;
}

function TeacherStudents({ subjects, enrollments, peopleById, onCreated }) {
  const [selectedSubject, setSelectedSubject] = useState('all');
  const roster = useMemo(() => {
    const targetEnrollments = selectedSubject === 'all' ? enrollments : enrollments.filter((e) => e.subject_id === selectedSubject);
    const unique = new Map();
    targetEnrollments.forEach((enrollment) => {
      const person = peopleById[enrollment.student_id];
      if (!person) return;
      const existing = unique.get(person.id) ?? { ...person, subjects: [] };
      existing.subjects.push(subjects.find((s) => s.id === enrollment.subject_id)?.name ?? 'Subject');
      unique.set(person.id, existing);
    });
    return [...unique.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [enrollments, selectedSubject, peopleById, subjects]);
  return <>
    <PageHeading eyebrow="CLASS ROSTER" title="Students" description="Create student logins and add them to one of your subjects. Students cannot view one another’s records." />
    <div className="split-layout">
      <div className="split-main">
        <div className="panel roster-panel"><div className="panel-heading roster-heading"><div><h2>Enrolled students</h2><p>{roster.length} students in the selected view</p></div><select className="compact-select" value={selectedSubject} onChange={(e) => setSelectedSubject(e.target.value)}><option value="all">All my subjects</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          {roster.length ? <div className="roster-list">{roster.map((person) => <div className="roster-row" key={person.id}><div className="avatar">{initials(person.full_name)}</div><div className="roster-person"><strong>{person.full_name}</strong><span>{person.subjects.join(', ')}</span></div><span className="role-chip">Student</span></div>)}</div> : <EmptyState icon={Users} title="No students in this view" detail="Create a student account using the form, then assign the student to a subject." />}
        </div>
      </div>
      <div className="split-side"><AccountForm role="student" subjects={subjects} requireSubject title="Create student account" description="Create a login and enroll the student in one of your subjects." onCreated={onCreated} /></div>
    </div>
  </>;
}

function ReportsPage({ scores, subjects, peopleById, subjectsById, filterSubject, setFilterSubject, search, setSearch, title }) {
  const rows = scores.map((entry) => ({
    ...entry,
    studentName: peopleById[entry.student_id]?.full_name ?? 'Student',
    subjectName: subjectsById[entry.subject_id]?.name ?? '—',
  }));
  const exportRows = rows.filter((row) => filterSubject === 'all' || row.subject_id === filterSubject);
  return <>
    <PageHeading eyebrow="DATA & EXPORTS" title={title} description="Review submitted scores and export a spreadsheet-ready CSV file for your records." action={<button className="btn btn-primary" onClick={() => downloadCsv(exportRows, 'classtrack-score-report.csv')} disabled={!exportRows.length}><Download size={16} /> Export CSV</button>} />
    <div className="panel filter-panel"><div className="filter-field"><label className="field-label">Subject</label><select className="input" value={filterSubject} onChange={(e) => setFilterSubject(e.target.value)}><option value="all">All subjects</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></div><div className="filter-field search-field"><label className="field-label">Search records</label><div className="search-wrap"><Search size={16} /><input className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Student, subject, activity, category…" /></div></div><div className="filter-total"><strong>{rows.length}</strong><span>visible records</span></div></div>
    <div className="table-toolbar"><div><h2>Score records</h2><p>Scores are visible according to your account permissions.</p></div><span className="record-count">{exportRows.length} shown</span></div>
    <ScoreTable scores={exportRows} role="teacher" peopleById={peopleById} subjectsById={subjectsById} />
    <p className="export-note"><FileSpreadsheet size={15} /> CSV files open in Microsoft Excel, Google Sheets, and other spreadsheet apps.</p>
  </>;
}

function StaffOverview({ profile, profiles, subjects, scores, onGo, loading }) {
  const teachers = profiles.filter((p) => p.role === 'teacher').length;
  const students = profiles.filter((p) => p.role === 'student').length;
  return <>
    <PageHeading eyebrow="STAFF CONTROL CENTER" title={`Hello, ${profile.full_name.split(' ')[0]}`} description="Monitor the school score system and manage teacher access." action={<button className="btn btn-primary" onClick={() => onGo('accounts')}><UserPlus size={16} /> Create teacher</button>} />
    <div className="admin-banner"><div className="admin-banner-icon"><ShieldCheck size={22} /></div><div><strong>Staff moderator access</strong><span>You can review school-wide data and create teacher accounts. Student score privacy is still enforced for student logins.</span></div></div>
    <div className="stats-grid"><StatCard label="Teacher accounts" value={teachers} hint="Authorized teaching staff" icon={Users} /><StatCard label="Student accounts" value={students} hint="Registered learners" icon={GraduationCap} tone="blue" /><StatCard label="Subjects" value={subjects.length} hint="Across the school" icon={BookOpen} tone="green" /><StatCard label="Score records" value={scores.length} hint="Submitted records" icon={ClipboardList} tone="amber" /></div>
    <div className="section-header"><div><h2>Staff tools</h2><p>Manage accounts and review school-wide submissions.</p></div></div>
    <div className="quick-actions"><button className="quick-action-card" onClick={() => onGo('accounts')}><span className="quick-icon"><UserPlus size={19} /></span><strong>Manage accounts</strong><span>Create teacher accounts and review registered users.</span><ArrowRight size={17} /></button><button className="quick-action-card" onClick={() => onGo('subjects')}><span className="quick-icon quick-blue"><BookOpen size={19} /></span><strong>All subjects</strong><span>See subjects created by the school’s teachers.</span><ArrowRight size={17} /></button><button className="quick-action-card" onClick={() => onGo('reports')}><span className="quick-icon quick-green"><FileSpreadsheet size={19} /></span><strong>School score records</strong><span>Review records across all subjects.</span><ArrowRight size={17} /></button></div>
  </>;
}

function StaffAccounts({ profiles, onCreated }) {
  const [search, setSearch] = useState('');
  const filtered = profiles.filter((p) => [p.full_name, p.role].some((v) => v.toLowerCase().includes(search.toLowerCase())));
  return <>
    <PageHeading eyebrow="STAFF MANAGEMENT" title="Accounts" description="Create teacher logins and review the accounts registered in the portal." />
    <div className="split-layout"><div className="split-main"><div className="panel roster-panel"><div className="panel-heading"><div><h2>Registered accounts</h2><p>{profiles.length} accounts in the system</p></div></div><div className="search-wrap roster-search"><Search size={16} /><input className="input" placeholder="Search by name or role…" value={search} onChange={(e) => setSearch(e.target.value)} /></div><div className="roster-list">{filtered.map((person) => <div className="roster-row" key={person.id}><div className="avatar">{initials(person.full_name)}</div><div className="roster-person"><strong>{person.full_name}</strong><span>{person.role === 'staff' ? 'Staff moderator' : ROLE_LABELS[person.role]}</span></div><span className={`role-chip role-${person.role}`}>{ROLE_LABELS[person.role]}</span></div>)}</div></div></div><div className="split-side"><AccountForm role="teacher" title="Create teacher account" description="Create a teacher login. Teachers can create subjects and student accounts." onCreated={onCreated} /></div></div>
  </>;
}

function StaffSubjects({ subjects, peopleById, onOpen }) {
  return <>
    <PageHeading eyebrow="SCHOOL STRUCTURE" title="All subjects" description="Browse all subjects managed by teachers across the school." />
    {subjects.length ? <div className="subject-grid subject-grid-large">{subjects.map((subject) => <SubjectCard key={subject.id} subject={subject} teacher={peopleById[subject.teacher_id]?.full_name ?? 'Teacher'} scoreCount={0} onClick={() => onOpen(subject.id)} />)}</div> : <EmptyState icon={BookOpen} title="No subjects yet" detail="Teachers’ subjects will appear here after they create them." />}
  </>;
}

export default App;
