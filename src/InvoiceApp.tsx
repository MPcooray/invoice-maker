import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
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
import { Customer, Invitation, Product, TeamMember, TeamRole, acceptInvitation, archiveProduct, cancelInvitation, createInvitation, deleteCustomer, loadCatalogs, loadTeam, saveCustomer, saveProduct } from './catalog';
import { SubscriptionSnapshot, loadSubscription, purchasePro, restorePro } from './subscriptions';

const STORAGE_KEY = 'invoxa:workspace:v2';
const PRE_CLOUD_BACKUP_KEY = 'invoxa:workspace:pre-cloud:v2';
const LEGACY_CLOUD_OWNER_KEY = 'invoxa:legacy-cloud-owner:v1';
const INSTALLED_AUTH_CALLBACK_URL = 'invoxa://auth/callback';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Expo Go receives an exp:// callback; installed development/store builds use invoxa://.
const AUTH_CALLBACK_URL = Linking.createURL('auth/callback', { scheme: 'invoxa' });
const accountStorageKey = (userId: string) => `${STORAGE_KEY}:${userId}`;
type Tab = 'Home' | 'Invoices' | 'Templates' | 'Business';
type Preview = { invoice: Invoice; sample: boolean };
const colors: Record<string, string> = { Draft: '#77727F', Sent: '#2563EB', Paid: '#15803D', Overdue: '#C02642' };
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Please try again.';
WebBrowser.maybeCompleteAuthSession();

function authCallbackParams(url: string) {
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
  const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  return new URLSearchParams([query, hash].filter(Boolean).join('&'));
}

const authCallbackTasks = new Map<string, Promise<{ recovery: boolean; oauth: boolean }>>();
function finishAuthCallback(url: string): Promise<{ recovery: boolean; oauth: boolean }> {
  const existing = authCallbackTasks.get(url);
  if (existing) return existing;
  const task = (async () => {
    const params = authCallbackParams(url);
    const recovery = params.get('type') === 'recovery';
    const oauth = !params.get('type');
    const callbackError = params.get('error_description') ?? params.get('error');
    if (callbackError) throw new Error(callbackError.replace(/\+/g, ' '));

    const client = requireSupabase();
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    if (accessToken && refreshToken) {
      const { error } = await client.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      if (error) throw error;
      return { recovery, oauth };
    }
    const code = params.get('code');
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) throw error;
      return { recovery, oauth };
    }
    throw new Error('The sign-in callback did not contain a valid session.');
  })();
  authCallbackTasks.set(url, task);
  void task.catch(() => authCallbackTasks.delete(url));
  return task;
}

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
  const sessionUserId = useRef<string | null>(null);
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
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [manager, setManager] = useState<'customers' | 'products' | 'team' | null>(null);
  const [customerForm, setCustomerForm] = useState({ id: '', name: '', email: '', address: '' });
  const [productForm, setProductForm] = useState({ id: '', name: '', description: '', rate: '', currency: 'USD' });
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamRole>('staff');
  const [inviteToken, setInviteToken] = useState('');
  const [subscription, setSubscription] = useState<SubscriptionSnapshot>({ configured: false, isPro: false, package: null, priceText: '' });
  const [subscriptionError, setSubscriptionError] = useState('');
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
      sessionUserId.current = data.session?.user.id ?? null;
      setSession(data.session); setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
      const nextUserId = nextSession?.user.id ?? null;
      if (sessionUserId.current !== nextUserId) {
        setCloudReady(false);
        setCloudError('');
        setSyncState(nextSession ? 'Syncing…' : 'Offline');
      }
      sessionUserId.current = nextUserId;
      setSession(nextSession); setAuthReady(true);
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (!nextSession) { setCloudReady(false); setSyncState('Offline'); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || Platform.OS === 'web') return;
    const handleAuthUrl = async (url: string | null) => {
      if (!url || (!url.startsWith(AUTH_CALLBACK_URL) && !url.startsWith(INSTALLED_AUTH_CALLBACK_URL)) || handledAuthUrl.current === url) return;
      handledAuthUrl.current = url;
      try {
        const result = await finishAuthCallback(url);
        if (result.recovery) setPasswordRecovery(true);
        else if (!result.oauth) Alert.alert('Email confirmed', 'Your InvoiceFlow account is ready.');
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

  async function connectCloud(targetSession: Session | null = session) {
    if (!targetSession || !loaded) return;
    const targetUserId = targetSession.user.id;
    setBusy(true); setCloudError(''); setSyncState('Syncing…');
    try {
      const remote = await loadCloudWorkspace(workspaceRef.current.activeId);
      let next: Workspace;
      if (remote) {
        const cached = await AsyncStorage.getItem(accountStorageKey(targetUserId));
        if (cached) await AsyncStorage.setItem(`${PRE_CLOUD_BACKUP_KEY}:${targetUserId}`, cached);
        next = remote;
      } else {
        const cached = await AsyncStorage.getItem(accountStorageKey(targetUserId));
        const legacyOwner = await AsyncStorage.getItem(LEGACY_CLOUD_OWNER_KEY);
        const seed = cached ? decodeWorkspace(cached) : legacyOwner ? createWorkspace() : workspaceRef.current;
        next = await syncCloudWorkspace(emptyCloudBaseline(), seed, targetSession.user);
        if (!cached && !legacyOwner) await AsyncStorage.setItem(LEGACY_CLOUD_OWNER_KEY, targetUserId);
      }
      // Ignore a response that belongs to an account which signed out or was replaced
      // while the network request was running.
      if (sessionUserId.current !== targetUserId) return;
      await useWorkspace(next, targetUserId); setCloudReady(true); setSyncState('Synced');
    } catch (error) {
      if (sessionUserId.current === targetUserId) { setCloudError(errorMessage(error)); setCloudReady(false); setSyncState('Offline'); }
    } finally { if (sessionUserId.current === targetUserId) setBusy(false); }
  }
  // Use the complete session as a dependency. A Google sign-in can refresh the
  // session for the same user id, and that still needs an immediate cloud load.
  useEffect(() => { if (loaded && authReady && session && !passwordRecovery) void connectCloud(session); }, [loaded, authReady, session, passwordRecovery]);
  // Refresh automatically when the app returns from the Google browser or from
  // the background. The Sync button remains only as a recovery option.
  useEffect(() => {
    if (!loaded || !session || passwordRecovery) return;
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void connectCloud(session); });
    return () => listener.remove();
  }, [loaded, session, passwordRecovery]);

  async function refreshExtras() {
    if (!cloudReady || !uuidPattern.test(workspaceRef.current.activeId)) return;
    const businessId = workspaceRef.current.activeId;
    try {
      const [catalog, team] = await Promise.all([loadCatalogs(businessId), loadTeam(businessId)]);
      setCustomers(catalog.customers); setProducts(catalog.products); setMembers(team.members); setInvitations(team.invitations);
    } catch (error) { Alert.alert('Could not load business tools', errorMessage(error)); }
  }
  useEffect(() => { void refreshExtras(); }, [cloudReady, workspace.activeId]);
  useEffect(() => {
    if (!session) { setSubscription({ configured: false, isPro: false, package: null, priceText: '' }); return; }
    setSubscriptionError('');
    void loadSubscription(session.user.id).then(setSubscription).catch(error => setSubscriptionError(errorMessage(error)));
  }, [session?.user.id]);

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
    if (templates.find(t => t.id === invoice.templateId)?.pro && !subscription.isPro) { setShowPro(true); return; }
    const saved = { ...invoice, number: invoice.number.trim(), updatedAt: new Date().toISOString() };
    const ok = await persist(previous => saveRecord(previous, saved));
    if (ok) { setEditing(null); setDetailId(saved.id); }
  }
  async function share(invoice: Invoice, sample = false) {
    if (exportingRef.current) return;
    if (!sample && templates.find(t => t.id === invoice.templateId)?.pro && !subscription.isPro) { setShowPro(true); return; }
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
  if (!cloudReady) {
    if (!cloudError) return null;
    return <SafeAreaView style={s.center}><Ionicons name="cloud-offline-outline" size={44} color="#7254E8" /><Text style={s.title}>Could not open cloud data</Text><Text style={[s.body, { textAlign: 'center' }]}>{cloudError}</Text><Button title="Retry sync" onPress={() => void connectCloud()} /><Button secondary title="Sign out" onPress={() => void requireSupabase().auth.signOut()} /></SafeAreaView>;
  }

  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}><StatusBar style="dark" />
    <View style={s.header}><View><Text style={s.eyebrow}>{tab === 'Home' ? `InvoiceFlow · ${today()}` : 'InvoiceFlow'}</Text><Text style={s.title}>{tab === 'Home' ? 'Your business, at a glance' : tab}</Text></View></View>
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
      <Text style={s.body}>Three free layouts for everyday invoices. Pro layouts are fuller pages, each with its own structure. Preview any of them with a sample invoice.</Text>
      <View style={s.grid}>{templates.map(t => <View key={t.id} style={s.templateCard}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Preview ${t.name} template`} onPress={() => setPreview({ invoice: sample(t.id), sample: true })}>
          <TemplateSketch id={t.id} accent={t.accent} />
          <Text style={[s.caption, s.templatePreviewLabel]}>Tap to preview</Text>
        </Pressable>
        <Text style={s.cardTitle}>{t.name} {t.pro ? '· PRO' : '· FREE'}</Text><Text style={[s.caption, s.templateDescription]}>{t.subtitle}</Text><Button compact secondary title={t.pro && !subscription.isPro ? 'Pro details' : data.templateId === t.id ? 'Selected ✓' : 'Use template'} disabled={busy} onPress={() => t.pro && !subscription.isPro ? setShowPro(true) : void persist(d => ({ ...d, templateId: t.id }))} />
      </View>)}</View>
    </ScrollView>}
    {tab === 'Business' && <BusinessForm key={profile.id} business={data.business} busy={busy} accountEmail={session.user.email ?? 'Signed-in account'} syncState={syncState} isPro={subscription.isPro} onSync={() => void connectCloud()} onSignOut={() => void requireSupabase().auth.signOut()} onSave={async business => { if (await persist(d => ({ ...d, business }))) Alert.alert('Business saved', 'These details will be used for new invoices. Existing invoices keep their original business details.'); }} onPro={() => setShowPro(true)} onCustomers={() => setManager('customers')} onProducts={() => { if (!productForm.id) setProductForm(value => ({ ...value, currency: data.business.currency })); setManager('products'); }} onTeam={() => setManager('team')} />}
    <SafeAreaView edges={['bottom']} style={s.nav}><View style={s.row}>{(['Home', 'Invoices', 'Templates', 'Business'] as Tab[]).map((t, index) => <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: t === tab }} onPress={() => setTab(t)} style={s.navItem}><Ionicons name={(['home-outline', 'document-text-outline', 'color-palette-outline', 'business-outline'] as const)[index]} size={22} color={tab === t ? '#7254E8' : '#8E899A'} /><Text style={[s.navLabel, tab === t && s.link]}>{t}</Text></Pressable>)}</View></SafeAreaView>

    <Sheet visible={!!detail || !!editing} title={editing?.number ?? detail?.number ?? ''} onClose={() => editing ? closeEditor.current() : setDetailId(null)}>
      {editing && <Editor key={editing.id} invoice={editing} busy={busy} customers={customers} products={products} isPro={subscription.isPro} onClose={() => setEditing(null)} onSave={saveInvoice} onPreview={invoice => setPreview({ invoice, sample: false })} closeRef={closeEditor} />}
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
    <Sheet visible={manager === 'customers'} title="Customer catalog" onClose={() => setManager(null)}><CatalogCustomers customers={customers} form={customerForm} busy={busy} onForm={setCustomerForm} onSave={async () => { if (!customerForm.name.trim()) { Alert.alert('Customer name required'); return; } setBusy(true); try { await saveCustomer(profile.id, customerForm); setCustomerForm({ id: '', name: '', email: '', address: '' }); const catalog = await loadCatalogs(profile.id); setCustomers(catalog.customers); } catch (error) { Alert.alert('Could not save customer', errorMessage(error)); } finally { setBusy(false); } }} onDelete={async id => { setBusy(true); try { await deleteCustomer(profile.id, id); setCustomers(value => value.filter(item => item.id !== id)); setCustomerForm({ id: '', name: '', email: '', address: '' }); } catch (error) { Alert.alert('Could not delete customer', errorMessage(error)); } finally { setBusy(false); } }} /></Sheet>
    <Sheet visible={manager === 'products'} title="Product & service catalog" onClose={() => setManager(null)}><CatalogProducts products={products} form={productForm} busy={busy} onForm={setProductForm} onSave={async () => { if (!productForm.name.trim() || !productForm.rate.trim()) { Alert.alert('Name and price required'); return; } setBusy(true); try { await saveProduct(profile.id, productForm); setProductForm({ id: '', name: '', description: '', rate: '', currency: data.business.currency }); const catalog = await loadCatalogs(profile.id); setProducts(catalog.products); } catch (error) { Alert.alert('Could not save item', errorMessage(error)); } finally { setBusy(false); } }} onArchive={async id => { setBusy(true); try { await archiveProduct(profile.id, id); setProducts(value => value.filter(item => item.id !== id)); setProductForm({ id: '', name: '', description: '', rate: '', currency: data.business.currency }); } catch (error) { Alert.alert('Could not archive item', errorMessage(error)); } finally { setBusy(false); } }} /></Sheet>
    <Sheet visible={manager === 'team'} title="Business team" onClose={() => setManager(null)}><TeamManager members={members} invitations={invitations} canInvite={members.some(member => member.user_id === session.user.id && (member.role === 'owner' || member.role === 'admin'))} email={inviteEmail} role={inviteRole} token={inviteToken} busy={busy} onEmail={setInviteEmail} onRole={setInviteRole} onToken={setInviteToken} onInvite={async () => { if (!isValidEmail(normalizeEmail(inviteEmail))) { Alert.alert('Enter a valid email'); return; } setBusy(true); try { const invitation = await createInvitation(profile.id, inviteEmail, inviteRole); setInvitations(value => [invitation, ...value.filter(item => item.email !== invitation.email)]); setInviteEmail(''); await Share.share({ title: `Join ${data.business.name} on InvoiceFlow`, message: `You have been invited to ${data.business.name} on InvoiceFlow. Sign in with ${invitation.email}, open Business → Team, and enter this invitation code:\n\n${invitation.token}` }); } catch (error) { Alert.alert('Could not invite team member', errorMessage(error)); } finally { setBusy(false); } }} onCancel={async id => { setBusy(true); try { await cancelInvitation(id); setInvitations(value => value.filter(item => item.id !== id)); } catch (error) { Alert.alert('Could not cancel invitation', errorMessage(error)); } finally { setBusy(false); } }} onAccept={async () => { if (!uuidPattern.test(inviteToken.trim())) { Alert.alert('Enter the complete invitation code'); return; } setBusy(true); try { await acceptInvitation(inviteToken); setInviteToken(''); await connectCloud(); Alert.alert('Invitation accepted', 'The shared business is now available in your business switcher.'); } catch (error) { Alert.alert('Could not accept invitation', errorMessage(error)); } finally { setBusy(false); } }} /></Sheet>
    <Sheet visible={showPro} title="InvoiceFlow Pro" onClose={() => setShowPro(false)}><ScrollView contentContainerStyle={s.content}><Ionicons name="sparkles" size={45} color="#7254E8" /><Text style={s.title}>{subscription.isPro ? 'InvoiceFlow Pro is active' : 'More ways to make it yours'}</Text><Text style={s.body}>Pro unlocks the seven premium layouts. Invoice creation remains unlimited on both plans.</Text>{subscriptionError ? <View style={s.notice}><Text style={s.noticeTitle}>Store connection issue</Text><Text style={s.body}>{subscriptionError}</Text></View> : subscription.isPro ? <View style={s.notice}><Text style={s.noticeTitle}>PRO · ACTIVE</Text><Text style={s.body}>Premium templates are ready to use on this account.</Text></View> : subscription.configured && subscription.package ? <><View style={s.notice}><Text style={s.noticeTitle}>InvoiceFlow Pro {subscription.priceText ? `· ${subscription.priceText}` : ''}</Text><Text style={s.body}>The purchase is processed securely by Google Play. You can restore it on another Android device using the same store account.</Text></View><Button title={busy ? 'Opening Google Play…' : 'Upgrade to Pro'} disabled={busy} onPress={async () => { setBusy(true); try { const active = await purchasePro(subscription.package!); setSubscription(value => ({ ...value, isPro: active })); if (active) { setShowPro(false); Alert.alert('Welcome to Pro', 'All premium templates are unlocked.'); } } catch (error) { Alert.alert('Purchase not completed', errorMessage(error)); } finally { setBusy(false); } }} /><Button secondary title="Restore purchase" disabled={busy} onPress={async () => { setBusy(true); try { const active = await restorePro(); setSubscription(value => ({ ...value, isPro: active })); Alert.alert(active ? 'Purchase restored' : 'No purchase found', active ? 'InvoiceFlow Pro is active.' : 'No active Pro entitlement was found for this store account.'); } catch (error) { Alert.alert('Could not restore', errorMessage(error)); } finally { setBusy(false); } }} /></> : <View style={s.notice}><Text style={s.noticeTitle}>Store setup is not connected</Text><Text style={s.body}>Add the RevenueCat Google API key and configure the “pro” entitlement and Google Play product before testing purchases. Free templates remain available.</Text></View>}<Button secondary title="Close" onPress={() => setShowPro(false)} /></ScrollView></Sheet>
  </SafeAreaView>;
}

function Editor({ invoice, busy, customers, products, isPro, onClose, onSave, onPreview, closeRef }: { invoice: Invoice; busy: boolean; customers: Customer[]; products: Product[]; isPro: boolean; onClose: () => void; onSave: (i: Invoice) => Promise<void>; onPreview: (i: Invoice) => void; closeRef: React.RefObject<() => void> }) {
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
    {!!customers.length && <><Text style={s.caption}>Choose a saved customer</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll}>{customers.map(customer => <Chip key={customer.id} title={customer.name} active={draft.client === customer.name && draft.clientEmail === customer.email} onPress={() => setDraft(value => ({ ...value, client: customer.name, clientEmail: customer.email, clientAddress: customer.address }))} />)}</ScrollView></>}
    <Field label="Client name *" value={draft.client} onChange={v => change('client', v)} />
    <Field label="Client email" value={draft.clientEmail} onChange={v => change('clientEmail', v)} keyboard="email-address" />
    <Field label="Client address" value={draft.clientAddress} onChange={v => change('clientAddress', v)} multiline />
    <Text style={s.label}>INVOICE NUMBER · {draft.number}</Text><Text style={s.caption}>Assigned automatically when first saved. Editing or deleting invoices does not reset the sequence.</Text>
    <View style={s.row}><View style={s.flex}><Field label="Issued · YYYY-MM-DD" value={draft.issueDate} onChange={v => change('issueDate', v)} /></View><View style={s.flex}><Field label="Due · YYYY-MM-DD" value={draft.dueDate} onChange={v => change('dueDate', v)} /></View></View>
    <Text style={s.label}>CURRENCY</Text><CurrencyChips value={draft.business.currency} onChange={currency => change('business', { ...draft.business, currency })} />
    <Text style={s.subtitle}>Items</Text>{!!products.length && <><Text style={s.caption}>Add from your product & service catalog</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipScroll}>{products.map(product => <Chip key={product.id} title={product.name} active={false} onPress={() => { if (product.currency !== draft.business.currency) { Alert.alert('Currency does not match', `${product.name} is saved in ${product.currency}. Change the invoice currency or update the catalog item.`); return; } change('items', [...draft.items, { id: uid(), description: product.description || product.name, quantity: '1', rate: (product.unit_price_minor / 100).toFixed(2) }]); }} />)}</ScrollView></>}{draft.items.map((item, index) => <View key={item.id} style={s.card}>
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
    <Text style={s.label}>TEMPLATE</Text><View style={s.wrap}>{templates.filter(t => isPro || !t.pro).map(t => <Chip key={t.id} title={t.name} active={draft.templateId === t.id} onPress={() => change('templateId', t.id)} />)}</View>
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
        if (!data.session) Alert.alert('Check your email', 'Open the newest confirmation message on this device. It will return you to InvoiceFlow automatically.');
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
      Alert.alert('Check your email', 'If an InvoiceFlow account exists for that address, a password-reset link is on its way. Open the newest email on this Android device.');
    } catch (error) { Alert.alert('Could not send password reset', errorMessage(error)); }
    finally { setWorking(false); }
  }
  async function signInWithGoogle() {
    setWorking(true);
    try {
      const { data, error } = await requireSupabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: AUTH_CALLBACK_URL, skipBrowserRedirect: true } });
      if (error) throw error;
      if (!data.url) throw new Error('Google sign-in could not be opened.');
      const result = await WebBrowser.openAuthSessionAsync(data.url, AUTH_CALLBACK_URL);
      if (result.type === 'success') await finishAuthCallback(result.url);
      else if (result.type !== 'cancel' && result.type !== 'dismiss') throw new Error('Google sign-in did not finish.');
    } catch (error) { Alert.alert('Could not sign in with Google', errorMessage(error)); }
    finally { setWorking(false); }
  }
  return <SafeAreaView style={s.safe} edges={['top', 'bottom', 'left', 'right']}>
    <StatusBar style="dark" />
    <KeyboardAvoidingView style={s.authWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.authContent} keyboardShouldPersistTaps="handled">
        <View style={s.authMark}><Ionicons name="document-text" size={34} color="#fff" /></View>
        <Text style={s.title}>InvoiceFlow</Text>
        <Text style={[s.body, { textAlign: 'center' }]}>Your invoices, payments and business records—securely available across your devices.</Text>
        <View style={s.authCard}>
          <View style={s.wrap}>{(['Sign in', 'Create account'] as const).map(value => <Chip key={value} title={value} active={mode === value} onPress={() => setMode(value)} />)}</View>
          <Field label="Email" value={email} onChange={setEmail} keyboard="email-address" placeholder="you@business.com" />
          <Field label="Password" value={password} onChange={setPassword} secure showPasswordToggle placeholder="At least 6 characters" />
          <Button title={working ? 'Please wait…' : mode} disabled={working} onPress={() => void submit()} />
          {mode === 'Sign in' && <Button secondary title="Forgot password?" disabled={working} onPress={() => void requestPasswordReset()} />}
          {mode === 'Create account' && <Button secondary title="Resend confirmation email" disabled={working} onPress={() => void resendConfirmation()} />}
          <Text style={[s.eyebrow, { textAlign: 'center', marginVertical: 10 }]}>OR</Text>
          <Button secondary title={working ? 'Please wait…' : mode === 'Sign in' ? 'Sign in with Google' : 'Create account with Google'} disabled={working} onPress={() => void signInWithGoogle()} />
          <Text style={s.caption}>Google sign-in and passwords are handled by Supabase Auth. Authentication secrets are never stored inside your invoice records.</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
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

function BusinessForm({ business, busy, accountEmail, syncState, isPro, onSync, onSignOut, onSave, onPro, onCustomers, onProducts, onTeam }: { business: Business; busy: boolean; accountEmail: string; syncState: string; isPro: boolean; onSync: () => void; onSignOut: () => void; onSave: (b: Business) => Promise<void>; onPro: () => void; onCustomers: () => void; onProducts: () => void; onTeam: () => void }) {
  const [form, setForm] = useState({ ...business });
  const update = (key: keyof Business, value: string) => setForm(f => ({ ...f, [key]: value }));
  return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><Text style={s.body}>Your business details are copied onto each new invoice. Saved invoices retain their original details.</Text>
    <Field label="Business name *" value={form.name} onChange={v => update('name', v)} /><Field label="Email" keyboard="email-address" value={form.email} onChange={v => update('email', v)} /><Field label="Address" multiline value={form.address} onChange={v => update('address', v)} /><Field label="Payment instructions" multiline value={form.paymentDetails} onChange={v => update('paymentDetails', v)} placeholder="Bank name, account details, or payment instructions" />
    <Text style={s.label}>DEFAULT CURRENCY</Text><CurrencyChips value={form.currency} onChange={v => update('currency', v)} />
    <Button title={busy ? 'Saving…' : 'Save business'} disabled={busy} onPress={() => { if (!form.name.trim()) Alert.alert('Business name required'); else if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) Alert.alert('Check your email address'); else void onSave(form); }} />
    <Text style={s.subtitle}>Business tools</Text><View style={s.card}><Button secondary title="Customers" onPress={onCustomers} /><Button secondary title="Products & services" onPress={onProducts} /><Button secondary title="Team invitations" onPress={onTeam} /></View>
    <View style={s.notice}><Text style={s.noticeTitle}>{isPro ? 'Pro plan · 10 templates' : 'Free plan · 3 templates'}</Text><Text style={s.body}>{isPro ? 'All premium layouts are unlocked. Invoice creation is unlimited.' : 'Create unlimited invoices with Simple, Modern and Professional.'}</Text><Button title={isPro ? 'Manage Pro' : 'Explore Pro'} secondary onPress={onPro} /></View>
    <View style={s.card}><Text style={s.subtitle}>Cloud account</Text><Text style={s.body}>{accountEmail}</Text><Text style={s.caption}>{syncState} · A device cache remains available for fast startup.</Text><Button secondary title={busy ? 'Syncing…' : 'Sync now'} disabled={busy} onPress={onSync} /><Button secondary title="Sign out" disabled={busy} onPress={() => Alert.alert('Sign out?', 'Your cloud data stays safe and the local cache remains on this device.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', onPress: onSignOut }])} /></View>
  </ScrollView>;
}

function CatalogCustomers({ customers, form, busy, onForm, onSave, onDelete }: { customers: Customer[]; form: { id: string; name: string; email: string; address: string }; busy: boolean; onForm: (value: { id: string; name: string; email: string; address: string }) => void; onSave: () => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const blank = { id: '', name: '', email: '', address: '' };
  return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><Text style={s.body}>Save customers once, then fill the Bill to section with one tap while creating an invoice.</Text>{customers.map(customer => <Pressable key={customer.id} style={s.invoiceRow} onPress={() => onForm({ id: customer.id, name: customer.name, email: customer.email, address: customer.address })}><View style={s.invoiceIcon}><Ionicons name="person-outline" size={22} color="#7254E8" /></View><View style={s.flex}><Text style={s.cardTitle}>{customer.name}</Text><Text style={s.caption}>{customer.email || customer.address || 'No contact details'}</Text></View><Ionicons name="create-outline" size={20} color="#7254E8" /></Pressable>)}
    {!customers.length && <Empty title="No saved customers" text="Add your first customer below." />}
    <View style={s.card}><View style={s.section}><Text style={s.subtitle}>{form.id ? 'Edit customer' : 'New customer'}</Text>{!!form.id && <Pressable onPress={() => onForm(blank)}><Text style={s.link}>New</Text></Pressable>}</View><Field label="Customer name *" value={form.name} onChange={name => onForm({ ...form, name })} /><Field label="Email" keyboard="email-address" value={form.email} onChange={email => onForm({ ...form, email })} /><Field label="Address" multiline value={form.address} onChange={address => onForm({ ...form, address })} /><Button title={busy ? 'Saving…' : 'Save customer'} disabled={busy} onPress={() => void onSave()} />{!!form.id && <Button secondary title="Delete customer" disabled={busy} onPress={() => Alert.alert('Delete customer?', 'Existing invoices keep their copied customer details.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void onDelete(form.id) }])} />}</View>
  </ScrollView>;
}

function CatalogProducts({ products, form, busy, onForm, onSave, onArchive }: { products: Product[]; form: { id: string; name: string; description: string; rate: string; currency: string }; busy: boolean; onForm: (value: { id: string; name: string; description: string; rate: string; currency: string }) => void; onSave: () => Promise<void>; onArchive: (id: string) => Promise<void> }) {
  const blank = { id: '', name: '', description: '', rate: '', currency: form.currency || 'USD' };
  return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><Text style={s.body}>Store products or services with a standard price, then add them to invoice line items in one tap.</Text>{products.map(product => <Pressable key={product.id} style={s.invoiceRow} onPress={() => onForm({ id: product.id, name: product.name, description: product.description, rate: (product.unit_price_minor / 100).toFixed(2), currency: product.currency })}><View style={s.invoiceIcon}><Ionicons name="cube-outline" size={22} color="#7254E8" /></View><View style={s.flex}><Text style={s.cardTitle}>{product.name}</Text><Text style={s.caption}>{money(product.unit_price_minor, product.currency)}</Text></View><Ionicons name="create-outline" size={20} color="#7254E8" /></Pressable>)}
    {!products.length && <Empty title="No catalog items" text="Add your first product or service below." />}
    <View style={s.card}><View style={s.section}><Text style={s.subtitle}>{form.id ? 'Edit item' : 'New item'}</Text>{!!form.id && <Pressable onPress={() => onForm(blank)}><Text style={s.link}>New</Text></Pressable>}</View><Field label="Name *" value={form.name} onChange={name => onForm({ ...form, name })} /><Field label="Description" multiline value={form.description} onChange={description => onForm({ ...form, description })} /><Field label="Unit price *" keyboard="decimal-pad" value={form.rate} onChange={rate => onForm({ ...form, rate })} /><Text style={s.label}>CURRENCY</Text><CurrencyChips value={form.currency} onChange={currency => onForm({ ...form, currency })} /><Button title={busy ? 'Saving…' : 'Save item'} disabled={busy} onPress={() => void onSave()} />{!!form.id && <Button secondary title="Archive item" disabled={busy} onPress={() => Alert.alert('Archive item?', 'It will disappear from the catalog but existing invoices will not change.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Archive', onPress: () => void onArchive(form.id) }])} />}</View>
  </ScrollView>;
}

function TeamManager({ members, invitations, canInvite, email, role, token, busy, onEmail, onRole, onToken, onInvite, onCancel, onAccept }: { members: TeamMember[]; invitations: Invitation[]; canInvite: boolean; email: string; role: TeamRole; token: string; busy: boolean; onEmail: (value: string) => void; onRole: (value: TeamRole) => void; onToken: (value: string) => void; onInvite: () => Promise<void>; onCancel: (id: string) => Promise<void>; onAccept: () => Promise<void> }) {
  return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><Text style={s.body}>Each member only sees businesses they belong to. Owners and admins can invite staff or other admins.</Text><Text style={s.subtitle}>Members</Text>{members.map(member => <View key={member.user_id} style={s.invoiceRow}><View style={s.invoiceIcon}><Ionicons name="people-outline" size={22} color="#7254E8" /></View><View style={s.flex}><Text style={s.cardTitle}>{member.email}</Text><Text style={s.caption}>{member.role.toUpperCase()} · Joined {member.joined_at.slice(0, 10)}</Text></View></View>)}
    {canInvite ? <View style={s.card}><Text style={s.subtitle}>Invite a team member</Text><Field label="Email *" keyboard="email-address" value={email} onChange={onEmail} /><View style={s.wrap}>{(['staff', 'admin'] as TeamRole[]).map(value => <Chip key={value} title={value === 'staff' ? 'Staff' : 'Admin'} active={role === value} onPress={() => onRole(value)} />)}</View><Text style={s.caption}>Admins can change business settings and send invitations. Staff can manage invoices, customers, products and expenses.</Text><Button title={busy ? 'Creating invite…' : 'Create & share invitation'} disabled={busy} onPress={() => void onInvite()} /></View> : <View style={s.notice}><Text style={s.noticeTitle}>Staff access</Text><Text style={s.body}>Ask a business owner or admin to invite new members.</Text></View>}
    {canInvite && !!invitations.length && <><Text style={s.subtitle}>Pending invitations</Text>{invitations.map(invitation => <View key={invitation.id} style={s.card}><Text style={s.cardTitle}>{invitation.email}</Text><Text style={s.caption}>{invitation.role.toUpperCase()} · Expires {invitation.expires_at.slice(0, 10)}</Text><Button compact secondary title="Share code" onPress={() => void Share.share({ message: `InvoiceFlow invitation code:\n${invitation.token}` })} /><Button compact secondary title="Cancel invitation" disabled={busy} onPress={() => void onCancel(invitation.id)} /></View>)}</>}
    <View style={s.card}><Text style={s.subtitle}>Accept an invitation</Text><Text style={s.body}>Sign in with the invited email, paste the code you received, and accept it.</Text><Field label="Invitation code" value={token} onChange={onToken} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" /><Button secondary title={busy ? 'Joining…' : 'Accept invitation'} disabled={busy} onPress={() => void onAccept()} /></View>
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
function Field({ label, value, onChange, placeholder, keyboard, multiline, secure, showPasswordToggle }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; keyboard?: 'decimal-pad' | 'email-address'; multiline?: boolean; secure?: boolean; showPasswordToggle?: boolean }) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const input = <TextInput accessibilityLabel={label} style={[s.input, showPasswordToggle && passwordStyles.input, multiline && s.multiline]} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor="#9C95A8" keyboardType={keyboard} autoCapitalize={keyboard === 'email-address' || secure ? 'none' : 'sentences'} autoCorrect={!secure} secureTextEntry={secure && !passwordVisible} multiline={multiline} maxLength={multiline ? 4000 : 200} />;
  return <View style={s.field}><Text style={s.label}>{label}</Text>{showPasswordToggle ? <View style={passwordStyles.inputWrap}>{input}<Pressable accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'} onPress={() => setPasswordVisible(visible => !visible)} style={passwordStyles.toggle}><Ionicons name={passwordVisible ? 'eye-outline' : 'eye-off-outline'} size={21} color="#736980" /></Pressable></View> : input}</View>;
}
function CurrencyChips({ value, onChange }: { value: string; onChange: (v: string) => void }) { return <View style={s.wrap}>{['USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED'].map(c => <Chip key={c} title={c} active={value === c} onPress={() => onChange(c)} />)}</View>; }
function Empty({ title, text }: { title: string; text: string }) { return <View style={s.empty}><Ionicons name="document-text-outline" size={34} color="#A294C2" /><Text style={s.subtitle}>{title}</Text><Text style={s.body}>{text}</Text></View>; }
function InvoiceRow({ invoice, onPress }: { invoice: Invoice; onPress: () => void }) { const state = status(invoice); return <Pressable onPress={onPress} style={s.invoiceRow}><View style={s.invoiceIcon}><Ionicons name="document-text-outline" size={23} color="#7254E8" /></View><View style={s.flex}><Text style={s.cardTitle}>{invoice.client}</Text><Text style={s.caption}>{invoice.number} · {invoice.business.currency}</Text></View><View style={s.right}><Text style={s.cardTitle}>{money(totals(invoice).total, invoice.business.currency)}</Text><Text style={[s.badge, { color: colors[state], backgroundColor: `${colors[state]}12` }]}>{state}</Text></View></Pressable>; }

function TemplateSketch({ id, accent }: { id: string; accent: string }) {
  const lines = [0, 1, 2].map(n => <View key={n} style={s.paperLine} />);
  const total = <Text allowFontScaling={false} style={[s.paperTotal, { color: id === 'bold' || id === 'corporate' || id === 'creative' ? '#fff' : accent }]}>330.00</Text>;
  if (id === 'modern') return <View style={[s.paper, s.paperFlush, { borderTopColor: accent }]}><View style={[s.sketchBand, { backgroundColor: accent }]}><Text allowFontScaling={false} style={s.sketchOnDark}>MODERN</Text><Text allowFontScaling={false} style={s.sketchOnDarkSub}>Your business</Text></View><View style={s.sketchChips}>{['Issued', 'Due', 'USD'].map(label => <View key={label} style={s.sketchChip}><Text allowFontScaling={false} numberOfLines={1} style={s.sketchChipLabel}>{label}</Text></View>)}</View><View style={s.sketchPad}>{lines}{total}</View></View>;
  if (id === 'professional') return <View style={[s.paper, { borderTopColor: accent }]}><Text allowFontScaling={false} style={[s.paperTitle, { color: accent, fontSize: 15 }]}>Professional</Text><View style={[s.sketchRule, { backgroundColor: accent }]} /><View style={[s.sketchRule, { backgroundColor: accent, marginTop: -6 }]} /><View style={s.sketchChips}>{['No.', 'Issued', 'Due', 'USD'].map(label => <View key={label} style={s.sketchChip}><Text allowFontScaling={false} numberOfLines={1} style={s.sketchChipLabel}>{label}</Text></View>)}</View>{lines}{total}</View>;
  if (id === 'minimal') return <View style={[s.paper, { borderTopWidth: 0, borderColor: '#222' }]}><Text allowFontScaling={false} style={s.sketchKicker}>INVOICE</Text><Text allowFontScaling={false} style={[s.paperTitle, { fontWeight: '300', fontSize: 28, color: '#222', letterSpacing: 1 }]}>001</Text><View style={s.sketchRule} />{lines}{total}</View>;
  if (id === 'elegant') return <View style={[s.paper, s.sketchCenter, { borderTopColor: accent, borderTopWidth: 1, borderBottomWidth: 1, borderBottomColor: accent, borderRadius: 0 }]}><Text allowFontScaling={false} style={[s.paperTitle, { fontFamily: 'serif', color: accent, textAlign: 'center' }]}>Elegant</Text><Text allowFontScaling={false} style={[s.caption, { textAlign: 'center' }]}>✦</Text>{lines}{total}</View>;
  if (id === 'corporate') return <View style={[s.paper, s.paperFlush]}><View style={[s.sketchBand, { backgroundColor: accent }]}><Text allowFontScaling={false} style={s.sketchOnDark}>CORPORATE</Text><Text allowFontScaling={false} style={s.sketchOnDarkSub}>Invoice 001</Text></View><View style={s.sketchPad}>{lines}<View style={[s.sketchTotalBand, { backgroundColor: accent }]}>{total}</View></View></View>;
  if (id === 'creative') return <View style={[s.paper, { backgroundColor: '#FFF6EE', borderTopWidth: 0 }]}><View style={[s.sketchCard, { backgroundColor: '#fff' }]}><Text allowFontScaling={false} style={[s.paperTitle, { color: accent, fontSize: 16 }]}>Creative</Text></View><View style={s.sketchChips}><View style={[s.sketchCard, { flex: 1 }]}><Text allowFontScaling={false} style={s.caption}>Client</Text></View><View style={[s.sketchCard, { flex: 1 }]}><Text allowFontScaling={false} style={s.caption}>Dates</Text></View></View><View style={[s.sketchTotalBand, { backgroundColor: accent, borderRadius: 14 }]}>{total}</View></View>;
  if (id === 'bold') return <View style={[s.paper, { borderTopWidth: 12, borderTopColor: accent }]}><Text allowFontScaling={false} style={[s.paperTitle, { fontSize: 26, color: accent, letterSpacing: -1 }]}>INVOICE</Text>{lines}<View style={[s.sketchTotalBand, { backgroundColor: accent }]}>{total}</View></View>;
  if (id === 'service') return <View style={[s.paper, { borderTopWidth: 0, borderLeftWidth: 5, borderLeftColor: accent }]}><Text allowFontScaling={false} style={[s.sketchKicker, { color: accent }]}>SERVICES</Text>{[0, 1, 2].map(n => <View key={n} style={s.sketchService}><View style={[s.paperLine, { flex: 1, marginTop: 0 }]} /><Text allowFontScaling={false} style={[s.caption, { color: accent, marginLeft: 8 }]}>120</Text></View>)}{total}</View>;
  if (id === 'product') return <View style={[s.paper, { borderTopColor: accent }]}><View style={s.sketchService}><Text allowFontScaling={false} style={[s.paperTitle, { color: accent, fontSize: 15 }]}>Product</Text><View style={[s.sketchChip, { borderColor: accent }]}><Text allowFontScaling={false} style={[s.caption, { color: accent }]}>001</Text></View></View>{[1, 2, 3].map(n => <View key={n} style={[s.sketchService, n % 2 === 0 && { backgroundColor: '#F2F7F1' }]}><Text allowFontScaling={false} style={[s.caption, { color: accent, width: 16 }]}>{n}</Text><View style={[s.paperLine, { flex: 1, marginTop: 0 }]} /></View>)}{total}</View>;
  return <View style={[s.paper, { borderTopColor: accent }]}><Text allowFontScaling={false} style={[s.paperTitle, { color: accent }]}>Simple</Text><Text allowFontScaling={false} style={s.caption}>YOUR BUSINESS</Text>{lines}{total}</View>;
}

const s = StyleSheet.create({
  templatePreviewLabel: { textAlign: 'center' },
  templateDescription: { flexGrow: 1 },
  sketchChipLabel: { color: '#81798C', fontSize: 9, lineHeight: 13 },
  flex: { flex: 1 }, safe: { flex: 1, backgroundColor: '#F8F7FB' }, center: { flex: 1, padding: 25, justifyContent: 'center', alignItems: 'center', gap: 16 }, authWrap: { flex: 1 }, authContent: { flexGrow: 1, padding: 24, justifyContent: 'center', alignItems: 'center' }, authCard: { width: '100%', maxWidth: 440, backgroundColor: '#fff', padding: 20, borderRadius: 22, borderWidth: 1, borderColor: '#EAE5EF', marginTop: 18 }, authMark: { width: 64, height: 64, borderRadius: 20, backgroundColor: '#7254E8', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }, header: { padding: 20, paddingBottom: 12 }, eyebrow: { color: '#898292', fontSize: 10, fontWeight: '800', letterSpacing: 1.1, marginBottom: 6 }, title: { fontSize: 25, fontWeight: '800', color: '#292333', letterSpacing: -.7 }, subtitle: { fontSize: 18, fontWeight: '800', color: '#292333', marginVertical: 8 }, content: { padding: 20, paddingTop: 8, paddingBottom: 40 }, body: { color: '#746C80', fontSize: 14, lineHeight: 21, marginVertical: 6 }, caption: { color: '#81798C', fontSize: 11, lineHeight: 17, marginVertical: 5 }, hero: { padding: 23, borderRadius: 24, backgroundColor: '#7254E8', marginBottom: 16 }, heroLabel: { color: '#E3DAFF', fontSize: 11, fontWeight: '800', letterSpacing: 1 }, heroAmount: { fontSize: 34, color: '#fff', fontWeight: '800', marginTop: 12 }, heroAmountDark: { fontSize: 34, color: '#292333', fontWeight: '800', marginVertical: 15 }, heroSub: { color: '#E3DAFF', fontSize: 12, marginBottom: 10, marginTop: 4 }, button: { backgroundColor: '#7254E8', paddingHorizontal: 16, paddingVertical: 14, minHeight: 49, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginVertical: 7 }, buttonText: { color: '#fff', fontSize: 14, fontWeight: '800', textAlign: 'center' }, secondaryButton: { backgroundColor: '#EEE9FB', borderWidth: 1, borderColor: '#DFD6F6' }, lightButton: { backgroundColor: '#fff' }, row: { flexDirection: 'row', gap: 12 }, wrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginVertical: 9 }, stat: { flex: 1, backgroundColor: '#fff', borderRadius: 18, padding: 15, borderWidth: 1, borderColor: '#EAE5EF' }, statValue: { fontSize: 19, fontWeight: '800', color: '#292333' }, section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginVertical: 10 }, link: { color: '#7254E8', fontWeight: '700' }, notice: { backgroundColor: '#EEE9FB', borderRadius: 18, padding: 17, marginVertical: 18 }, noticeTitle: { color: '#554077', fontSize: 15, fontWeight: '800' }, empty: { backgroundColor: '#fff', borderRadius: 18, padding: 23, alignItems: 'center', marginVertical: 12 }, invoiceRow: { backgroundColor: '#fff', borderRadius: 17, padding: 15, marginBottom: 10, flexDirection: 'row', gap: 12, alignItems: 'center', borderWidth: 1, borderColor: '#EAE5EF' }, invoiceIcon: { backgroundColor: '#F0EBFC', width: 40, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, cardTitle: { color: '#332C40', fontSize: 14, fontWeight: '700' }, right: { alignItems: 'flex-end', maxWidth: '46%' }, badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 10, fontWeight: '700', marginTop: 5 }, chipScroll: { marginBottom: 12 }, chip: { paddingHorizontal: 13, paddingVertical: 11, backgroundColor: '#EEEAF3', borderRadius: 12, marginRight: 4, minHeight: 42, justifyContent: 'center' }, activeChip: { backgroundColor: '#7254E8' }, chipText: { color: '#756B85', fontSize: 12, fontWeight: '700' }, field: { marginVertical: 9 }, label: { color: '#736980', fontSize: 11, fontWeight: '700', marginBottom: 7, marginTop: 8 }, input: { borderWidth: 1, borderColor: '#DDD6E6', borderRadius: 12, padding: 13, fontSize: 15, color: '#332C40', backgroundColor: '#fff', minHeight: 49 }, multiline: { minHeight: 76, textAlignVertical: 'top' }, card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#EAE5EF', borderRadius: 18, padding: 15, marginVertical: 8 }, grid: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }, templateCard: { width: '48%', marginVertical: 12 }, paper: { padding: 15, height: 230, overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: '#E1DAE9', borderTopWidth: 6, backgroundColor: '#fff' }, paperTitle: { fontSize: 19, fontWeight: '800', marginBottom: 6 }, paperLine: { height: 5, backgroundColor: '#E5DFED', marginTop: 12, borderRadius: 2 }, paperTotal: { textAlign: 'right', fontWeight: '800', marginTop: 12 }, paperFlush: { padding: 0, borderTopWidth: 0 }, sketchBand: { paddingHorizontal: 12, paddingVertical: 14 }, sketchOnDark: { color: '#fff', fontWeight: '800', fontSize: 15 }, sketchOnDarkSub: { color: '#fff', fontSize: 10, marginTop: 3 }, sketchChips: { flexDirection: 'row', gap: 4, paddingVertical: 8 }, sketchChip: { flex: 1, borderWidth: 1, borderColor: '#E5DFED', borderRadius: 6, paddingVertical: 4, paddingHorizontal: 3, alignItems: 'center' }, sketchPad: { paddingHorizontal: 12, paddingBottom: 10 }, sketchRule: { height: 1, backgroundColor: '#222', marginVertical: 6 }, sketchCenter: { alignItems: 'center' }, sketchKicker: { fontSize: 10, letterSpacing: 2, color: '#666', fontWeight: '700' }, sketchCard: { backgroundColor: '#fff', borderRadius: 10, padding: 8 }, sketchTotalBand: { marginTop: 10, paddingVertical: 8, paddingHorizontal: 10 }, sketchService: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }, nav: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#EAE5EF', paddingTop: 10 }, navItem: { flex: 1, alignItems: 'center', paddingVertical: 5, gap: 4 }, navLabel: { color: '#8E899A', fontSize: 10 }, sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#EAE5EF' }, iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, previewFooter: { padding: 14, backgroundColor: '#fff' },
});

const passwordStyles = StyleSheet.create({
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#DDD6E6',
    borderRadius: 12,
    backgroundColor: '#fff',
    minHeight: 49,
  },
  input: {
    flex: 1,
    borderWidth: 0,
    backgroundColor: 'transparent',
    minHeight: 47,
  },
  toggle: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
