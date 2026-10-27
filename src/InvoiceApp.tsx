import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { WebView } from 'react-native-webview';
import type { Session } from '@supabase/supabase-js';
import { Business, Data, Invoice, decodeData, initialData, money, newInvoice, status, templates, today, totals, uid, validate } from './domain';
import { invoiceHtml } from './document';
import { Workspace, Expense, activeProfile, createProfile, createWorkspace, decodeWorkspace, profitLoss, saveRecord, updateProfile, validateExpense, recordPayment, reopenInvoice, cashSummary } from './workspace';
import { emptyCloudBaseline, loadCloudWorkspace, syncCloudWorkspace } from './cloud';
import { isSupabaseConfigured, requireSupabase } from './lib/supabase';
import { isValidEmail, normalizeEmail, passwordResetIssue } from './auth';

const STORAGE_KEY = 'invoxa:workspace:v2';
const PRE_CLOUD_BACKUP_KEY = 'invoxa:workspace:pre-cloud:v2';
const LEGACY_CLOUD_OWNER_KEY = 'invoxa:legacy-cloud-owner:v1';
const INSTALLED_AUTH_CALLBACK_URL = 'invoxa://auth/callback';
// Expo Go receives an exp:// callback; installed development/store builds use invoxa://.
const AUTH_CALLBACK_URL = Linking.createURL('auth/callback', { scheme: 'invoxa' });
const accountStorageKey = (userId: string) => `${STORAGE_KEY}:${userId}`;
type Tab = 'Home' | 'Invoices' | 'Templates' | 'Business';
type Preview = { invoice: Invoice; sample: boolean };
const colors: Record<string, string> = { Draft: '#77727F', Sent: '#2563EB', Paid: '#15803D', Overdue: '#C02642' };
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Please try again.';

export default function InvoiceApp() { return <SafeAreaProvider><AppContent /></SafeAreaProvider>; }

function AppContent() {
  const [workspace, setWorkspace] = useState<Workspace>(() => createWorkspace());
  const workspaceRef = useRef(workspace);
  const profile = activeProfile(workspace);
  const data = profile.data;
  const current = useRef(data);
  const [loaded, setLoaded] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [syncState, setSyncState] = useState<'Synced' | 'Syncing…' | 'Offline'>('Offline');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [tab, setTab] = useState<Tab>('Home');
  const [editing, setEditing] = useState<Invoice | null>(null);
  const closeEditor = useRef<() => void>(() => {});
  const [detailId, setDetailId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [showPro, setShowPro] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [manageBusinesses, setManageBusinesses] = useState(false);
  const [businessName, setBusinessName] = useState('');
  const [expense, setExpense] = useState<Expense | null>(null);
  const [period, setPeriod] = useState('All time');
  const [paymentDate, setPaymentDate] = useState(today());
  const [paymentMethod, setPaymentMethod] = useState('Bank transfer');
  const [paymentReference, setPaymentReference] = useState('');
  useEffect(() => { setPaymentDate(today()); setPaymentMethod('Bank transfer'); setPaymentReference(''); }, [detailId]);
  const [currency, setCurrency] = useState('USD');
  const [exporting, setExporting] = useState(false);
  const exportingRef = useRef(false);
  const handledAuthUrl = useRef('');

  async function load() {
    setLoadError('');
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const legacy = raw ? null : await AsyncStorage.getItem('invoxa:data:v1');
      const nextWorkspace = raw ? decodeWorkspace(raw) : createWorkspace(legacy ? decodeData(legacy) : undefined);
      // Keep the original v1 key intact as a migration backup.
      if (!raw) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nextWorkspace));
      const next = activeProfile(nextWorkspace).data;
      workspaceRef.current = nextWorkspace; setWorkspace(nextWorkspace);
      current.current = next; setCurrency(next.business.currency); setLoaded(true);
    } catch { setLoadError('Your saved data could not be opened. It has not been overwritten. Restart the app or retry.'); }
  }
  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) { setAuthReady(true); return; }
    const client = requireSupabase();
    void client.auth.getSession().then(({ data, error }) => {
      if (error) setCloudError(error.message);
      setSession(data.session); setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession); setAuthReady(true);
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (!nextSession) { setCloudReady(false); setSyncState('Offline'); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || Platform.OS === 'web') return;
    const client = requireSupabase();
    const handleAuthUrl = async (url: string | null) => {
      if (!url || (!url.startsWith(AUTH_CALLBACK_URL) && !url.startsWith(INSTALLED_AUTH_CALLBACK_URL)) || handledAuthUrl.current === url) return;
      handledAuthUrl.current = url;
      const query = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
      const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
      const params = new URLSearchParams([query, hash].filter(Boolean).join('&'));
      const isRecovery = params.get('type') === 'recovery';
      const callbackError = params.get('error_description') ?? params.get('error');
      if (callbackError) {
        Alert.alert(isRecovery ? 'Could not open password reset' : 'Could not confirm email', callbackError.replace(/\+/g, ' '));
        return;
      }
      try {
        const accessToken = params.get('access_token');
        const refreshToken = params.get('refresh_token');
        if (accessToken && refreshToken) {
          const { error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (error) throw error;
          if (isRecovery) setPasswordRecovery(true);
          else Alert.alert('Email confirmed', 'Your Invoxa account is ready.');
          return;
        }
        const code = params.get('code');
        if (code) {
          const { error } = await client.auth.exchangeCodeForSession(code);
          if (error) throw error;
          if (isRecovery) setPasswordRecovery(true);
          else Alert.alert('Email confirmed', 'Your Invoxa account is ready.');
        }
      } catch (error) {
        Alert.alert('Could not finish sign in', errorMessage(error));
      }
    };
    void Linking.getInitialURL().then(handleAuthUrl);
    const subscription = Linking.addEventListener('url', event => { void handleAuthUrl(event.url); });
    return () => subscription.remove();
  }, []);

  async function useWorkspace(next: Workspace, userId = session?.user.id) {
    await AsyncStorage.setItem(userId ? accountStorageKey(userId) : STORAGE_KEY, JSON.stringify(next));
    workspaceRef.current = next; setWorkspace(next); current.current = activeProfile(next).data;
    setCurrency(activeProfile(next).data.business.currency);
  }

  async function connectCloud() {
    if (!session || !loaded) return;
    setBusy(true); setCloudError(''); setSyncState('Syncing…');
    try {
      const remote = await loadCloudWorkspace(workspaceRef.current.activeId);
      let next: Workspace;
      if (remote) {
        const cached = await AsyncStorage.getItem(accountStorageKey(session.user.id));
        if (cached) await AsyncStorage.setItem(`${PRE_CLOUD_BACKUP_KEY}:${session.user.id}`, cached);
        next = remote;
      } else {
        const cached = await AsyncStorage.getItem(accountStorageKey(session.user.id));
        const legacyOwner = await AsyncStorage.getItem(LEGACY_CLOUD_OWNER_KEY);
        const seed = cached ? decodeWorkspace(cached) : legacyOwner ? createWorkspace() : workspaceRef.current;
        next = await syncCloudWorkspace(emptyCloudBaseline(), seed, session.user);
        if (!cached && !legacyOwner) await AsyncStorage.setItem(LEGACY_CLOUD_OWNER_KEY, session.user.id);
      }
      await useWorkspace(next, session.user.id); setCloudReady(true); setSyncState('Synced');
    } catch (error) { setCloudError(errorMessage(error)); setCloudReady(false); setSyncState('Offline'); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (loaded && authReady && session && !passwordRecovery) void connectCloud(); }, [loaded, authReady, session?.user.id, passwordRecovery]);

  async function persist(update: (previous: Data) => Data): Promise<boolean> {
    const id = workspaceRef.current.activeId;
    return persistWorkspace(w => updateProfile(w, id, p => ({ ...p, data: update(p.data) })));
  }
  async function persistWorkspace(update: (previous: Workspace) => Workspace): Promise<boolean> {
    if (writing.current || !loaded) return false;
    writing.current = true; setBusy(true);
    try {
      const previous = workspaceRef.current;
      const desired = update(previous);
      setSyncState(session ? 'Syncing…' : 'Offline');
      const next = session ? await syncCloudWorkspace(previous, desired, session.user) : desired;
      await useWorkspace(next); setSyncState(session ? 'Synced' : 'Offline'); return true;
    } catch (error) { Alert.alert('Could not save', errorMessage(error)); return false; }
    finally { writing.current = false; setBusy(false); }
  }

  function startInvoice(source?: Invoice) {
    const invoice = newInvoice(current.current);
    if (source) Object.assign(invoice, { ...source, payment: undefined, id: invoice.id, number: invoice.number, status: 'Draft', issueDate: invoice.issueDate, dueDate: invoice.dueDate, createdAt: invoice.createdAt, updatedAt: invoice.updatedAt, items: source.items.map(item => ({ ...item, id: uid() })), business: { ...source.business } });
    setDetailId(null); setEditing(invoice);
  }
  async function saveInvoice(invoice: Invoice) {
    const issue = validate(invoice);
    if (issue) { Alert.alert('Check invoice', issue); return; }
    if (templates.find(t => t.id === invoice.templateId)?.pro) { setShowPro(true); return; }
    const saved = { ...invoice, number: invoice.number.trim(), updatedAt: new Date().toISOString() };
    const ok = await persist(previous => saveRecord(previous, saved));
    if (ok) { setEditing(null); setDetailId(saved.id); }
  }
  async function share(invoice: Invoice, sample = false) {
    if (exportingRef.current) return;
    if (!sample && templates.find(t => t.id === invoice.templateId)?.pro) { setShowPro(true); return; }
    exportingRef.current = true; setExporting(true);
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('File sharing is not available on this device.');
      const { uri } = await Print.printToFileAsync({ html: invoiceHtml(invoice, sample), width: 595, height: 842 });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `${invoice.number}.pdf` });
    } catch (error) { Alert.alert('Could not share PDF', errorMessage(error)); }
    finally { exportingRef.current = false; setExporting(false); }
  }
  function sample(templateId: string) {
    const invoice = newInvoice(initialData);
    return { ...invoice, number: 'SAMPLE-001', templateId, business: { name: 'Your business', email: 'hello@example.com', address: '123 Business Street', currency: 'USD', paymentDetails: 'Bank transfer · Account 12345678' }, client: 'Sample client', clientAddress: '45 Client Avenue', items: [{ id: 'sample', description: 'Design consultation', quantity: '2', rate: '150.00' }], tax: '10', notes: 'Thank you for choosing our services.' };
  }
  const detail = data.invoices.find(i => i.id === detailId);
  const currencies = Array.from(new Set([data.business.currency, ...data.invoices.map(i => i.business.currency), ...profile.expenses.map(e => e.currency)]));
  const selectedCurrency = currencies.includes(currency) ? currency : data.business.currency;
  const scoped = data.invoices.filter(i => i.business.currency === selectedCurrency);
  const outstanding = scoped.filter(i => i.status === 'Sent').reduce((a, i) => a + totals(i).total, 0);
  const paid = scoped.filter(i => i.status === 'Paid').reduce((a, i) => a + totals(i).total, 0);
  const overdue = scoped.filter(i => status(i) === 'Overdue').reduce((a, i) => a + totals(i).total, 0);
  const matchesFilter = (i: Invoice, f: string) => f === 'All' || (f === 'Unpaid' ? i.status !== 'Paid' : status(i) === f);
  const filtered = data.invoices.filter(i => matchesFilter(i, filter) && `${i.number} ${i.client}`.toLowerCase().includes(query.trim().toLowerCase()));
  const reportFrom = period === 'This month' ? `${today().slice(0, 7)}-01` : period === 'This year' ? `${today().slice(0, 4)}-01-01` : '';
  const report = profitLoss(profile, selectedCurrency, reportFrom, today());
  const cash = cashSummary(profile, selectedCurrency, reportFrom, today());

  if (!loaded || !authReady) return <SafeAreaView style={s.center}>{loadError ? <><Text style={s.body}>{loadError}</Text><Button title="Retry loading" onPress={() => void load()} /></> : <><ActivityIndicator color="#7254E8" /><Text style={s.body}>Opening your invoices…</Text></>}</SafeAreaView>;
  if (!isSupabaseConfigured) return <SafeAreaView style={s.center}><Ionicons name="cloud-offline-outline" size={44} color="#7254E8" /><Text style={s.title}>Cloud setup required</Text><Text style={[s.body, { textAlign: 'center' }]}>Add the Supabase project URL and publishable key to the app environment, then restart Expo.</Text></SafeAreaView>;
  if (passwordRecovery) return <PasswordRecoveryScreen onFinished={() => { setPasswordRecovery(false); setSession(null); setCloudReady(false); setSyncState('Offline'); }} />;
  if (!session) return <AuthScreen />;
  if (!cloudReady) return <SafeAreaView style={s.center}><Ionicons name="cloud-offline-outline" size={44} color="#7254E8" /><Text style={s.title}>Could not open cloud data</Text><Text style={[s.body, { textAlign: 'center' }]}>{cloudError || 'Connecting securely to Supabase…'}</Text>{cloudError ? <><Button title="Retry sync" onPress={() => void connectCloud()} /><Button secondary title="Sign out" onPress={() => void requireSupabase().auth.signOut()} /></> : <ActivityIndicator color="#7254E8" />}</SafeAreaView>;

  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}><StatusBar style="dark" />
    <View style={s.header}><View><Text style={s.eyebrow}>{tab === 'Home' ? today() : 'INVOXA'}</Text><Text style={s.title}>{tab === 'Home' ? 'Your business, at a glance' : tab}</Text></View></View>
    <Pressable disabled={busy} style={[s.notice, { marginHorizontal: 20, marginVertical: 4 }]} onPress={() => setManageBusinesses(true)}><Text style={s.noticeTitle}>{data.business.name || 'Your first business'} ▾</Text><Text style={s.caption}>Switch or add business · Next invoice {newInvoice(data).number}</Text></Pressable>
    {tab === 'Home' && <ScrollView contentContainerStyle={s.content}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll}>{currencies.map(c => <Chip key={c} title={c} active={c === selectedCurrency} onPress={() => setCurrency(c)} />)}</ScrollView>
      <View style={s.hero}><Text style={s.heroLabel}>OUTSTANDING · {selectedCurrency}</Text><Text style={s.heroAmount}>{money(outstanding, selectedCurrency)}</Text><Text style={s.heroSub}>Sent invoices awaiting payment</Text><Button title="+ Create invoice" light onPress={() => startInvoice()} /></View>
      <View style={s.row}><View style={s.stat}><Text style={s.eyebrow}>PAID · ALL TIME</Text><Text style={s.statValue}>{money(paid, selectedCurrency)}</Text></View><View style={s.stat}><Text style={s.eyebrow}>OVERDUE</Text><Text style={[s.statValue, { color: '#C02642' }]}>{money(overdue, selectedCurrency)}</Text></View></View>
      <Text style={s.subtitle}>Profit & loss · {selectedCurrency}</Text><View style={s.wrap}>{['All time', 'This month', 'This year'].map(p => <Chip key={p} title={p} active={period === p} onPress={() => setPeriod(p)} />)}</View>
      <View style={s.card}>{[['Revenue', report.revenue], ['Expenses', report.expenses], [report.profit < 0 ? 'Loss' : 'Profit', report.profit]].map(([label, amount]) => <View key={String(label)} style={s.section}><Text style={s.cardTitle}>{label}</Text><Text style={s.cardTitle}>{money(Number(amount), selectedCurrency)}</Text></View>)}<Text style={s.caption}>Through today. Revenue uses Sent/Paid invoices by issue date, after discounts and excluding sales tax. Expenses are the costs you record. This is a simple invoice-based report, not a complete accounting ledger.</Text></View>
      <Text style={s.subtitle}>Recorded payments · {period}</Text><View style={s.card}>{[['Money received', cash.received], ['Recorded expenses', cash.expenses], ['Received minus expenses', cash.balance]].map(([label, amount]) => <View key={String(label)} style={s.section}><Text style={s.cardTitle}>{label}</Text><Text style={s.cardTitle}>{money(Number(amount), selectedCurrency)}</Text></View>)}<Text style={s.caption}>Uses payment dates, not invoice dates. Receipts include invoice tax. This is a cash summary, separate from the profit report above.</Text>{cash.undated > 0 && <Text style={s.caption}>{cash.undated} older paid invoice(s) have no payment date. Open them and record payment details to include them here.</Text>}</View>
      <Button secondary title="+ Record expense" onPress={() => setExpense({ id: uid(), description: '', date: today(), amount: '', currency: selectedCurrency })} />
      <Text style={s.caption}>Recorded expenses · all dates · {selectedCurrency}</Text>
      {profile.expenses.filter(e => e.currency === selectedCurrency).map(e => <Pressable key={e.id} style={s.invoiceRow} onPress={() => setExpense({ ...e })}><View style={s.flex}><Text style={s.cardTitle}>{e.description}</Text><Text style={s.caption}>{e.date} · Tap to edit</Text></View><Text style={s.cardTitle}>{money(Math.round(Number(e.amount) * 100), e.currency)}</Text></Pressable>)}
      {!data.business.name && <Pressable style={s.notice} onPress={() => setTab('Business')}><Text style={s.noticeTitle}>Set up your business →</Text><Text style={s.body}>Add the details and payment instructions that appear on new invoices.</Text></Pressable>}
      <View style={s.section}><Text style={s.subtitle}>Recent invoices</Text><Pressable onPress={() => setTab('Invoices')}><Text style={s.link}>View all</Text></Pressable></View>
      {data.invoices.length ? data.invoices.slice(0, 5).map(i => <InvoiceRow key={i.id} invoice={i} onPress={() => setDetailId(i.id)} />) : <Empty title="Your first invoice starts here" text="Create an invoice, save it, and share a professional PDF with your client." />}
      <Text style={s.caption}>{syncState} · Cached on this device and backed up to your Supabase account.</Text>
    </ScrollView>}
    {tab === 'Invoices' && <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Field label="Search" value={query} onChange={setQuery} placeholder="Client or invoice number" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll}>{['All', 'Draft', 'Unpaid', 'Paid', 'Overdue'].map(f => <Chip key={f} title={`${f} ${data.invoices.filter(i => matchesFilter(i, f)).length}`} active={filter === f} onPress={() => setFilter(f)} />)}</ScrollView>
      {filtered.map(i => <InvoiceRow key={i.id} invoice={i} onPress={() => setDetailId(i.id)} />)}
      {!filtered.length && <Empty title={data.invoices.length ? 'No matching invoices' : 'No invoices yet'} text={data.invoices.length ? 'Try another search or status.' : 'Your saved invoices will appear here.'} />}
      <Button title="+ New invoice" onPress={() => startInvoice()} />
    </ScrollView>}
    {tab === 'Templates' && <ScrollView contentContainerStyle={s.content}>
      <Text style={s.body}>Three free layouts. Preview all ten designs with a sample invoice.</Text>
      <View style={s.grid}>{templates.map(t => <View key={t.id} style={s.templateCard}>
        <Pressable onPress={() => setPreview({ invoice: sample(t.id), sample: true })} accessibilityLabel={`Preview ${t.name} template`}><View style={[s.paper, { borderTopColor: t.accent, backgroundColor: ['modern', 'bold'].includes(t.id) ? `${t.accent}14` : '#fff' }]}><Text style={[s.paperTitle, { color: t.accent, fontFamily: t.id === 'elegant' ? 'serif' : undefined }]}>{t.id === 'bold' ? 'INVOICE' : t.name}</Text><Text style={s.caption}>YOUR BUSINESS</Text>{[1, 2, 3].map(n => <View key={n} style={s.paperLine} />)}<Text style={[s.paperTotal, { color: t.accent }]}>330.00</Text><Text style={s.caption}>Tap to preview</Text></View></Pressable>
        <Text style={s.cardTitle}>{t.name} {t.pro ? '· PRO' : '· FREE'}</Text><Text style={s.caption}>{t.subtitle}</Text><Button compact secondary title={t.pro ? 'Pro details' : data.templateId === t.id ? 'Selected ✓' : 'Use template'} disabled={busy} onPress={() => t.pro ? setShowPro(true) : void persist(d => ({ ...d, templateId: t.id }))} />
      </View>)}</View>
    </ScrollView>}
    {tab === 'Business' && <BusinessForm key={profile.id} business={data.business} busy={busy} accountEmail={session.user.email ?? 'Signed-in account'} syncState={syncState} onSync={() => void connectCloud()} onSignOut={() => void requireSupabase().auth.signOut()} onSave={async business => { if (await persist(d => ({ ...d, business }))) Alert.alert('Business saved', 'These details will be used for new invoices. Existing invoices keep their original business details.'); }} onPro={() => setShowPro(true)} />}
    <SafeAreaView edges={['bottom']} style={s.nav}><View style={s.row}>{(['Home', 'Invoices', 'Templates', 'Business'] as Tab[]).map((t, index) => <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: t === tab }} onPress={() => setTab(t)} style={s.navItem}><Ionicons name={(['home-outline', 'document-text-outline', 'color-palette-outline', 'business-outline'] as const)[index]} size={22} color={tab === t ? '#7254E8' : '#8E899A'} /><Text style={[s.navLabel, tab === t && s.link]}>{t}</Text></Pressable>)}</View></SafeAreaView>

    <Sheet visible={!!detail || !!editing} title={editing?.number ?? detail?.number ?? ''} onClose={() => editing ? closeEditor.current() : setDetailId(null)}>
      {editing && <Editor key={editing.id} invoice={editing} busy={busy} onClose={() => setEditing(null)} onSave={saveInvoice} onPreview={invoice => setPreview({ invoice, sample: false })} closeRef={closeEditor} />}
      {!editing && detail && <ScrollView contentContainerStyle={s.content}><Text style={s.title}>{detail.client}</Text><Text style={s.heroAmountDark}>{money(totals(detail).total, detail.business.currency)}</Text><Text style={s.body}>{status(detail)} · Due {detail.dueDate}</Text><Text style={s.caption}>Sharing does not automatically mark an invoice as sent.</Text>
        <Button title="Preview invoice" onPress={() => setPreview({ invoice: detail, sample: false })} />
        <Button title={exporting ? 'Preparing PDF…' : detail.status === 'Paid' ? 'Share paid PDF' : 'Share PDF'} disabled={exporting} onPress={() => void share(detail)} />
        <Button secondary title={detail.status === 'Paid' ? 'Paid invoice locked' : 'Edit invoice'} disabled={detail.status === 'Paid' || busy} onPress={() => setEditing(JSON.parse(JSON.stringify(detail)))} />
        <Text style={s.label}>PAYMENT STATUS · {detail.status === 'Paid' ? 'PAID' : 'UNPAID'}</Text>
        {detail.payment ? <View style={s.notice}><Text style={s.noticeTitle}>PAID · {money(detail.payment.amount, detail.payment.currency)}</Text><Text style={s.body}>{detail.payment.date} · {detail.payment.method}</Text>{!!detail.payment.reference && <Text style={s.body}>Reference: {detail.payment.reference}</Text>}<Text style={s.caption}>The updated PDF has the same number and template, a PAID seal, and zero balance due.</Text></View> : <View style={s.card}><Text style={s.subtitle}>{detail.status === 'Paid' ? 'Add missing payment details' : 'Record full payment'}</Text><Field label="Payment date · YYYY-MM-DD" value={paymentDate} onChange={setPaymentDate} /><View style={s.wrap}>{['Bank transfer', 'Cash', 'Card', 'Other'].map(method => <Chip key={method} title={method} active={paymentMethod === method} onPress={() => setPaymentMethod(method)} />)}</View><Field label="Payment reference (optional)" value={paymentReference} onChange={setPaymentReference} /><Text style={s.caption}>Records {money(totals(detail).total, detail.business.currency)} as received. This records a payment received outside the app; it does not charge the customer.</Text><Button title={busy ? 'Saving payment…' : 'Mark as paid'} disabled={busy} onPress={async () => { if (await persist(d => recordPayment(d, detail.id, paymentDate, paymentMethod, paymentReference))) { setPaymentReference(''); Alert.alert('Payment recorded', 'Income totals are updated. Use Preview invoice or Share PDF for the paid copy.'); } }} /></View>}
        {detail.status === 'Paid' ? <Button secondary title="Correct payment / mark unpaid" disabled={busy} onPress={() => Alert.alert('Reopen this invoice?', 'This removes the recorded receipt from income totals and the PAID stamp from future PDFs. Previously shared PDFs will not change.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Reopen', onPress: () => void persist(d => reopenInvoice(d, detail.id)) }])} /> : <View style={s.wrap}>{(['Draft', 'Sent'] as const).map(st => <Chip key={st} title={st === 'Sent' ? 'Sent · unpaid' : 'Draft · unpaid'} active={detail.status === st} disabled={busy} onPress={() => void persist(d => ({ ...d, invoices: d.invoices.map(i => i.id === detail.id ? { ...i, status: st, updatedAt: new Date().toISOString() } : i) }))} />)}</View>}
        <Button secondary title="Duplicate as new draft" onPress={() => startInvoice(detail)} />
        <Button secondary title="Delete invoice" disabled={busy} onPress={() => Alert.alert('Delete invoice?', `${detail.number} will be removed from this device. This cannot be undone.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { if (await persist(d => ({ ...d, invoices: d.invoices.filter(i => i.id !== detail.id) }))) setDetailId(null); } }])} />
      </ScrollView>}
      {(!!editing || !!detail) && preview && <PreviewSheet preview={preview} onClose={() => setPreview(null)} onShare={share} busy={exporting} />}
    </Sheet>
    {!editing && !detail && preview && <PreviewSheet preview={preview} onClose={() => setPreview(null)} onShare={share} busy={exporting} />}
    <Sheet visible={manageBusinesses} title="Your businesses" onClose={() => setManageBusinesses(false)}><ScrollView contentContainerStyle={s.content}><Text style={s.body}>Each business keeps its own invoice sequence, templates, expenses and reports. Businesses are synced to your account; team members added later will see only businesses they belong to.</Text>{workspace.profiles.map(p => <Button key={p.id} secondary title={`${p.data.business.name || 'Unnamed business'}${p.id === profile.id ? ' ✓' : ''}`} disabled={busy} onPress={async () => { if (await persistWorkspace(w => ({ ...w, activeId: p.id }))) { setCurrency(p.data.business.currency); setQuery(''); setFilter('All'); setManageBusinesses(false); } }} />)}<Field label="New business name" value={businessName} onChange={setBusinessName} /><Button title="Create business" disabled={busy} onPress={async () => { if (!businessName.trim()) { Alert.alert('Enter a business name'); return; } const created = createProfile({ ...initialData.business, name: businessName.trim() }); if (await persistWorkspace(w => ({ ...w, profiles: [...w.profiles, created], activeId: created.id }))) { setBusinessName(''); setQuery(''); setFilter('All'); setManageBusinesses(false); setTab('Business'); } }} /></ScrollView></Sheet>
    {expense && <Sheet visible title="Business expense" onClose={() => { if (!busy) setExpense(null); }}><ScrollView contentContainerStyle={s.content}><Text style={s.subtitle}>{data.business.name}</Text><Field label="Description" value={expense.description} onChange={description => setExpense({ ...expense, description })} /><Field label="Date · YYYY-MM-DD" value={expense.date} onChange={date => setExpense({ ...expense, date })} /><Field label="Cost (exclude recoverable tax)" keyboard="decimal-pad" value={expense.amount} onChange={amount => setExpense({ ...expense, amount })} /><CurrencyChips value={expense.currency} onChange={currency => setExpense({ ...expense, currency })} /><Button title="Save expense" disabled={busy} onPress={async () => { const issue = validateExpense(expense); if (issue) { Alert.alert('Check expense', issue); return; } if (await persistWorkspace(w => updateProfile(w, profile.id, p => ({ ...p, expenses: [expense, ...p.expenses.filter(e => e.id !== expense.id)] })))) setExpense(null); }} />{profile.expenses.some(e => e.id === expense.id) && <Button title="Delete expense" secondary disabled={busy} onPress={() => Alert.alert('Delete expense?', 'This changes the business profit/loss report.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => { if (await persistWorkspace(w => updateProfile(w, profile.id, p => ({ ...p, expenses: p.expenses.filter(e => e.id !== expense.id) })))) setExpense(null); } }])} />}</ScrollView></Sheet>}
    <Sheet visible={showPro} title="Invoxa Pro" onClose={() => setShowPro(false)}><View style={s.content}><Ionicons name="sparkles" size={45} color="#7254E8" /><Text style={s.title}>More ways to make it yours</Text><Text style={s.body}>Pro will unlock all ten templates. You can preview every design now.</Text><View style={s.notice}><Text style={s.noticeTitle}>Subscriptions are not available yet</Text><Text style={s.body}>You are on the Free plan. No trial or payment has been started. All three free templates are ready to use.</Text></View><Button title="Continue with Free" onPress={() => setShowPro(false)} /></View></Sheet>
  </SafeAreaView>;
}

function Editor({ invoice, busy, onClose, onSave, onPreview, closeRef }: { invoice: Invoice; busy: boolean; onClose: () => void; onSave: (i: Invoice) => Promise<void>; onPreview: (i: Invoice) => void; closeRef: React.RefObject<() => void> }) {
  const [draft, setDraft] = useState(invoice);
  const dirty = JSON.stringify(draft) !== JSON.stringify(invoice);
  const change = <K extends keyof Invoice>(key: K, value: Invoice[K]) => setDraft(d => ({ ...d, [key]: value }));
  const close = () => { if (busy) return; if (dirty) Alert.alert('Discard unsaved changes?', 'Save the invoice to keep your edits.', [{ text: 'Keep editing', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: onClose }]); else onClose(); };
  useEffect(() => { closeRef.current = close; });
  let calculated: ReturnType<typeof totals> | null = null; try { calculated = totals(draft); } catch { /* Invalid fields stay editable. */ }
  return <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <Text style={s.subtitle}>Business details</Text>
    <Field label="Business name *" value={draft.business.name} onChange={name => change('business', { ...draft.business, name })} />
    <Field label="Business email" value={draft.business.email} onChange={email => change('business', { ...draft.business, email })} keyboard="email-address" />
    <Field label="Business address" value={draft.business.address} onChange={address => change('business', { ...draft.business, address })} multiline />
    <Text style={s.subtitle}>Bill to</Text>
    <Field label="Client name *" value={draft.client} onChange={v => change('client', v)} />
    <Field label="Client email" value={draft.clientEmail} onChange={v => change('clientEmail', v)} keyboard="email-address" />
    <Field label="Client address" value={draft.clientAddress} onChange={v => change('clientAddress', v)} multiline />
    <Text style={s.label}>INVOICE NUMBER · {draft.number}</Text><Text style={s.caption}>Assigned automatically when first saved. Editing or deleting invoices does not reset the sequence.</Text>
    <View style={s.row}><View style={s.flex}><Field label="Issued · YYYY-MM-DD" value={draft.issueDate} onChange={v => change('issueDate', v)} /></View><View style={s.flex}><Field label="Due · YYYY-MM-DD" value={draft.dueDate} onChange={v => change('dueDate', v)} /></View></View>
    <Text style={s.label}>CURRENCY</Text><CurrencyChips value={draft.business.currency} onChange={currency => change('business', { ...draft.business, currency })} />
    <Text style={s.subtitle}>Items</Text>{draft.items.map((item, index) => <View key={item.id} style={s.card}>
      <View style={s.section}><Text style={s.cardTitle}>Item {index + 1}</Text><Pressable accessibilityLabel={`Remove item ${index + 1}`} onPress={() => change('items', draft.items.filter(i => i.id !== item.id))} style={s.iconButton}><Ionicons name="trash-outline" size={21} color="#C02642" /></Pressable></View>
      <Field label="Description *" value={item.description} onChange={description => change('items', draft.items.map(i => i.id === item.id ? { ...i, description } : i))} multiline />
      <View style={s.row}><View style={s.flex}><Field label="Quantity *" keyboard="decimal-pad" value={item.quantity} onChange={quantity => change('items', draft.items.map(i => i.id === item.id ? { ...i, quantity } : i))} /></View><View style={s.flex}><Field label="Unit price *" keyboard="decimal-pad" value={item.rate} onChange={rate => change('items', draft.items.map(i => i.id === item.id ? { ...i, rate } : i))} /></View></View>
    </View>)}
    <Button secondary title="+ Add item" onPress={() => change('items', [...draft.items, { id: uid(), description: '', quantity: '1', rate: '' }])} />
    <View style={s.row}><View style={s.flex}><Field label="Discount %" keyboard="decimal-pad" value={draft.discount} onChange={v => change('discount', v)} /></View><View style={s.flex}><Field label="Tax %" keyboard="decimal-pad" value={draft.tax} onChange={v => change('tax', v)} /></View></View>
    <Text style={s.caption}>Discount is applied before tax. Each line, discount and tax amount is rounded to two decimal places.</Text>
    <View style={s.card}>{calculated ? <>{[['Subtotal', calculated.subtotal], ['Discount', -calculated.discount], ['Tax', calculated.tax], ['Total', calculated.total]].map(([label, value]) => <View style={s.section} key={String(label)}><Text style={s.cardTitle}>{label}</Text><Text style={s.cardTitle}>{money(Number(value), draft.business.currency)}</Text></View>)}</> : <Text style={s.body}>Enter valid item prices, quantities, tax and discount to calculate totals.</Text>}</View>
    <Field label="Payment instructions" value={draft.business.paymentDetails} onChange={paymentDetails => change('business', { ...draft.business, paymentDetails })} multiline />
    <Field label="Notes" value={draft.notes} onChange={v => change('notes', v)} multiline />
    <Text style={s.label}>TEMPLATE</Text><View style={s.wrap}>{templates.filter(t => !t.pro).map(t => <Chip key={t.id} title={t.name} active={draft.templateId === t.id} onPress={() => change('templateId', t.id)} />)}</View>
    <Button secondary title="Preview" onPress={() => { const issue = validate(draft); if (issue) Alert.alert('Check invoice', issue); else onPreview(draft); }} />
    <Button title={busy ? 'Saving…' : 'Save invoice'} disabled={busy} onPress={() => void onSave(draft)} />
  </ScrollView></KeyboardAvoidingView>;
}

function AuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'Sign in' | 'Create account'>('Sign in');
  const [working, setWorking] = useState(false);
  async function submit() {
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) { Alert.alert('Check your email address'); return; }
    if (password.length < 6) { Alert.alert('Password too short', 'Use at least 6 characters.'); return; }
    setWorking(true);
    try {
      const client = requireSupabase();
      if (mode === 'Sign in') {
        const { error } = await client.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;
      } else {
        const { data, error } = await client.auth.signUp({ email: cleanEmail, password, options: { emailRedirectTo: AUTH_CALLBACK_URL } });
        if (error) throw error;
        if (!data.session) Alert.alert('Check your email', 'Open the newest confirmation message on this device. It will return you to Invoxa automatically.');
      }
    } catch (error) { Alert.alert(mode === 'Sign in' ? 'Could not sign in' : 'Could not create account', errorMessage(error)); }
    finally { setWorking(false); }
  }
  async function resendConfirmation() {
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) { Alert.alert('Enter the email address you registered with'); return; }
    setWorking(true);
    try {
      const { error } = await requireSupabase().auth.resend({ type: 'signup', email: cleanEmail, options: { emailRedirectTo: AUTH_CALLBACK_URL } });
      if (error) throw error;
      Alert.alert('Confirmation sent', 'Use the newest email. Older confirmation links may be expired.');
    } catch (error) { Alert.alert('Could not resend confirmation', errorMessage(error)); }
    finally { setWorking(false); }
  }
  async function requestPasswordReset() {
    const cleanEmail = normalizeEmail(email);
    if (!isValidEmail(cleanEmail)) { Alert.alert('Enter the email address you registered with'); return; }
    setWorking(true);
    try {
      const { error } = await requireSupabase().auth.resetPasswordForEmail(cleanEmail, { redirectTo: AUTH_CALLBACK_URL });
      if (error) throw error;
      Alert.alert('Check your email', 'If an Invoxa account exists for that address, a password-reset link is on its way. Open the newest email on this Android device.');
    } catch (error) { Alert.alert('Could not send password reset', errorMessage(error)); }
    finally { setWorking(false); }
  }
  return <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}><StatusBar style="dark" /><KeyboardAvoidingView style={s.authWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={s.authContent} keyboardShouldPersistTaps="handled"><View style={s.authMark}><Ionicons name="document-text" size={34} color="#fff" /></View><Text style={s.title}>Invoxa</Text><Text style={[s.body, { textAlign: 'center' }]}>Your invoices, payments and business records—securely available across your devices.</Text><View style={s.authCard}><View style={s.wrap}>{(['Sign in', 'Create account'] as const).map(value => <Chip key={value} title={value} active={mode === value} onPress={() => setMode(value)} />)}</View><Field label="Email" value={email} onChange={setEmail} keyboard="email-address" placeholder="you@business.com" /><Field label="Password" value={password} onChange={setPassword} secure placeholder="At least 6 characters" /><Button title={working ? 'Please wait…' : mode} disabled={working} onPress={() => void submit()} />{mode === 'Sign in' && <Button secondary title="Forgot password?" disabled={working} onPress={() => void requestPasswordReset()} />}{mode === 'Create account' && <Button secondary title="Resend confirmation email" disabled={working} onPress={() => void resendConfirmation()} />}<Text style={s.caption}>Your password is handled by Supabase Auth and is never stored inside your invoice records.</Text></View></ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

function PasswordRecoveryScreen({ onFinished }: { onFinished: () => void }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [working, setWorking] = useState(false);
  async function savePassword() {
    const issue = passwordResetIssue(password, confirmation);
    if (issue) { Alert.alert('Check your new password', issue); return; }
    setWorking(true);
    try {
      const client = requireSupabase();
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      await client.auth.signOut({ scope: 'local' });
      onFinished();
      Alert.alert('Password changed', 'Sign in with your new password.');
    } catch (error) { Alert.alert('Could not change password', errorMessage(error)); }
    finally { setWorking(false); }
  }
  async function cancel() {
    setWorking(true);
    try { await requireSupabase().auth.signOut({ scope: 'local' }); }
    finally { setWorking(false); onFinished(); }
  }
  return <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}><StatusBar style="dark" /><KeyboardAvoidingView style={s.authWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={s.authContent} keyboardShouldPersistTaps="handled"><View style={s.authMark}><Ionicons name="key" size={34} color="#fff" /></View><Text style={s.title}>Create a new password</Text><Text style={[s.body, { textAlign: 'center' }]}>Choose a password you have not used before. You will sign in again after it is changed.</Text><View style={s.authCard}><Field label="New password" value={password} onChange={setPassword} secure placeholder="At least 6 characters" /><Field label="Confirm new password" value={confirmation} onChange={setConfirmation} secure placeholder="Type it again" /><Button title={working ? 'Saving…' : 'Change password'} disabled={working} onPress={() => void savePassword()} /><Button secondary title="Cancel and return to sign in" disabled={working} onPress={() => void cancel()} /><Text style={s.caption}>For your security, the reset link is temporary and can only be used to create a new password.</Text></View></ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

function BusinessForm({ business, busy, accountEmail, syncState, onSync, onSignOut, onSave, onPro }: { business: Business; busy: boolean; accountEmail: string; syncState: string; onSync: () => void; onSignOut: () => void; onSave: (b: Business) => Promise<void>; onPro: () => void }) {
  const [form, setForm] = useState({ ...business });
  const update = (key: keyof Business, value: string) => setForm(f => ({ ...f, [key]: value }));
  return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><Text style={s.body}>Your business details are copied onto each new invoice. Saved invoices retain their original details.</Text>
    <Field label="Business name *" value={form.name} onChange={v => update('name', v)} /><Field label="Email" keyboard="email-address" value={form.email} onChange={v => update('email', v)} /><Field label="Address" multiline value={form.address} onChange={v => update('address', v)} /><Field label="Payment instructions" multiline value={form.paymentDetails} onChange={v => update('paymentDetails', v)} placeholder="Bank name, account details, or payment instructions" />
    <Text style={s.label}>DEFAULT CURRENCY</Text><CurrencyChips value={form.currency} onChange={v => update('currency', v)} />
    <Button title={busy ? 'Saving…' : 'Save business'} disabled={busy} onPress={() => { if (!form.name.trim()) Alert.alert('Business name required'); else if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) Alert.alert('Check your email address'); else void onSave(form); }} />
    <View style={s.notice}><Text style={s.noticeTitle}>Free plan · 3 templates</Text><Text style={s.body}>Create and share invoices with Simple, Modern and Professional.</Text><Button title="Explore Pro" secondary onPress={onPro} /></View>
    <View style={s.card}><Text style={s.subtitle}>Cloud account</Text><Text style={s.body}>{accountEmail}</Text><Text style={s.caption}>{syncState} · A device cache remains available for fast startup.</Text><Button secondary title={busy ? 'Syncing…' : 'Sync now'} disabled={busy} onPress={onSync} /><Button secondary title="Sign out" disabled={busy} onPress={() => Alert.alert('Sign out?', 'Your cloud data stays safe and the local cache remains on this device.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: onSignOut }])} /></View>
  </ScrollView>;
}

function PreviewSheet({ preview, onClose, onShare, busy }: { preview: Preview; onClose: () => void; onShare: (i: Invoice, sample?: boolean) => Promise<void>; busy: boolean }) {
  return <Sheet visible title={preview.sample ? 'Template sample' : 'Invoice preview'} onClose={onClose}><WebView style={s.flex} originWhitelist={['*']} source={{ html: invoiceHtml(preview.invoice, preview.sample) }} javaScriptEnabled={false} onShouldStartLoadWithRequest={request => request.url === 'about:blank'} /><View style={s.previewFooter}><Button title={busy ? 'Preparing PDF…' : preview.sample ? 'Share sample PDF' : 'Share PDF'} disabled={busy} onPress={() => void onShare(preview.invoice, preview.sample)} /></View></Sheet>;
}
function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      {/* A native modal has its own window. Measure its insets here, including nested previews. */}
      <SafeAreaProvider style={s.safe}>
        <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}>
          <View style={[s.sheetHeader, { minHeight: 58, flexShrink: 0, gap: 12 }]}>
            <Text numberOfLines={1} accessibilityRole="header" style={[s.subtitle, { flex: 1, marginVertical: 0 }]}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" style={[s.iconButton, { flexShrink: 0 }]} onPress={onClose}>
              <Ionicons name="close" size={26} color="#514B60" />
            </Pressable>
          </View>
          {children}
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
function Button({ title, onPress, secondary, light, compact, disabled }: { title: string; onPress: () => void; secondary?: boolean; light?: boolean; compact?: boolean; disabled?: boolean }) { return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, secondary && s.secondaryButton, light && s.lightButton, compact && { minHeight: 40 }, (pressed || disabled) && { opacity: .55 }]}><Text style={[s.buttonText, (secondary || light) && { color: '#6545D2' }]}>{title}</Text></Pressable>; }
function Chip({ title, active, onPress, disabled }: { title: string; active: boolean; onPress: () => void; disabled?: boolean }) { return <Pressable accessibilityRole="button" accessibilityState={{ selected: active, disabled: !!disabled }} disabled={disabled} onPress={onPress} style={[s.chip, active && s.activeChip]}><Text style={[s.chipText, active && { color: '#fff' }]}>{title}</Text></Pressable>; }
function Field({ label, value, onChange, placeholder, keyboard, multiline, secure }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; keyboard?: 'decimal-pad' | 'email-address'; multiline?: boolean; secure?: boolean }) { return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} style={[s.input, multiline && s.multiline]} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor="#9C95A8" keyboardType={keyboard} autoCapitalize={keyboard === 'email-address' || secure ? 'none' : 'sentences'} autoCorrect={!secure} secureTextEntry={secure} multiline={multiline} maxLength={multiline ? 4000 : 200} /></View>; }
function CurrencyChips({ value, onChange }: { value: string; onChange: (v: string) => void }) { return <View style={s.wrap}>{['USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED'].map(c => <Chip key={c} title={c} active={value === c} onPress={() => onChange(c)} />)}</View>; }
function Empty({ title, text }: { title: string; text: string }) { return <View style={s.empty}><Ionicons name="document-text-outline" size={34} color="#A294C2" /><Text style={s.subtitle}>{title}</Text><Text style={s.body}>{text}</Text></View>; }
function InvoiceRow({ invoice, onPress }: { invoice: Invoice; onPress: () => void }) { const state = status(invoice); return <Pressable onPress={onPress} style={s.invoiceRow}><View style={s.invoiceIcon}><Ionicons name="document-text-outline" size={23} color="#7254E8" /></View><View style={s.flex}><Text style={s.cardTitle}>{invoice.client}</Text><Text style={s.caption}>{invoice.number} · {invoice.business.currency}</Text></View><View style={s.right}><Text style={s.cardTitle}>{money(totals(invoice).total, invoice.business.currency)}</Text><Text style={[s.badge, { color: colors[state], backgroundColor: `${colors[state]}12` }]}>{state}</Text></View></Pressable>; }

const s = StyleSheet.create({
  flex: { flex: 1 }, safe: { flex: 1, backgroundColor: '#F8F7FB' }, center: { flex: 1, padding: 25, justifyContent: 'center', alignItems: 'center', gap: 16 }, authWrap: { flex: 1 }, authContent: { flexGrow: 1, padding: 24, justifyContent: 'center', alignItems: 'center' }, authCard: { width: '100%', maxWidth: 440, backgroundColor: '#fff', padding: 20, borderRadius: 22, borderWidth: 1, borderColor: '#EAE5EF', marginTop: 18 }, authMark: { width: 64, height: 64, borderRadius: 20, backgroundColor: '#7254E8', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }, header: { padding: 20, paddingBottom: 12 }, eyebrow: { color: '#898292', fontSize: 10, fontWeight: '800', letterSpacing: 1.1, marginBottom: 6 }, title: { fontSize: 25, fontWeight: '800', color: '#292333', letterSpacing: -.7 }, subtitle: { fontSize: 18, fontWeight: '800', color: '#292333', marginVertical: 8 }, content: { padding: 20, paddingTop: 8, paddingBottom: 40 }, body: { color: '#746C80', fontSize: 14, lineHeight: 21, marginVertical: 6 }, caption: { color: '#81798C', fontSize: 11, lineHeight: 17, marginVertical: 5 }, hero: { padding: 23, borderRadius: 24, backgroundColor: '#7254E8', marginBottom: 16 }, heroLabel: { color: '#E3DAFF', fontSize: 11, fontWeight: '800', letterSpacing: 1 }, heroAmount: { fontSize: 34, color: '#fff', fontWeight: '800', marginTop: 12 }, heroAmountDark: { fontSize: 34, color: '#292333', fontWeight: '800', marginVertical: 15 }, heroSub: { color: '#E3DAFF', fontSize: 12, marginBottom: 10, marginTop: 4 }, button: { backgroundColor: '#7254E8', paddingHorizontal: 16, paddingVertical: 14, minHeight: 49, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginVertical: 7 }, buttonText: { color: '#fff', fontSize: 14, fontWeight: '800', textAlign: 'center' }, secondaryButton: { backgroundColor: '#EEE9FB', borderWidth: 1, borderColor: '#DFD6F6' }, lightButton: { backgroundColor: '#fff' }, row: { flexDirection: 'row', gap: 12 }, wrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginVertical: 9 }, stat: { flex: 1, backgroundColor: '#fff', borderRadius: 18, padding: 15, borderWidth: 1, borderColor: '#EAE5EF' }, statValue: { fontSize: 19, fontWeight: '800', color: '#292333' }, section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginVertical: 10 }, link: { color: '#7254E8', fontWeight: '700' }, notice: { backgroundColor: '#EEE9FB', borderRadius: 18, padding: 17, marginVertical: 18 }, noticeTitle: { color: '#554077', fontSize: 15, fontWeight: '800' }, empty: { backgroundColor: '#fff', borderRadius: 18, padding: 23, alignItems: 'center', marginVertical: 12 }, invoiceRow: { backgroundColor: '#fff', borderRadius: 17, padding: 15, marginBottom: 10, flexDirection: 'row', gap: 12, alignItems: 'center', borderWidth: 1, borderColor: '#EAE5EF' }, invoiceIcon: { backgroundColor: '#F0EBFC', width: 40, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, cardTitle: { color: '#332C40', fontSize: 14, fontWeight: '700' }, right: { alignItems: 'flex-end', maxWidth: '46%' }, badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 10, fontWeight: '700', marginTop: 5 }, chipScroll: { marginBottom: 12 }, chip: { paddingHorizontal: 13, paddingVertical: 11, backgroundColor: '#EEEAF3', borderRadius: 12, marginRight: 4, minHeight: 42, justifyContent: 'center' }, activeChip: { backgroundColor: '#7254E8' }, chipText: { color: '#756B85', fontSize: 12, fontWeight: '700' }, field: { marginVertical: 9 }, label: { color: '#736980', fontSize: 11, fontWeight: '700', marginBottom: 7, marginTop: 8 }, input: { borderWidth: 1, borderColor: '#DDD6E6', borderRadius: 12, padding: 13, fontSize: 15, color: '#332C40', backgroundColor: '#fff', minHeight: 49 }, multiline: { minHeight: 76, textAlignVertical: 'top' }, card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#EAE5EF', borderRadius: 18, padding: 15, marginVertical: 8 }, grid: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }, templateCard: { width: '48%', marginVertical: 12 }, paper: { padding: 15, height: 195, borderRadius: 12, borderWidth: 1, borderColor: '#E1DAE9', borderTopWidth: 6 }, paperTitle: { fontSize: 19, fontWeight: '800', marginBottom: 6 }, paperLine: { height: 5, backgroundColor: '#E5DFED', marginTop: 12, borderRadius: 2 }, paperTotal: { textAlign: 'right', fontWeight: '800', marginTop: 15 }, nav: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#EAE5EF', paddingTop: 10 }, navItem: { flex: 1, alignItems: 'center', paddingVertical: 5, gap: 4 }, navLabel: { color: '#8E899A', fontSize: 10 }, sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#EAE5EF' }, iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, previewFooter: { padding: 14, backgroundColor: '#fff' },
});
