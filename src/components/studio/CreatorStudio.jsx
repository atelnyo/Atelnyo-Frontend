/**
 * src/components/studio/CreatorStudio.jsx
 *
 * Creator Studio — The professional workspace for Atelnyo creators.
 *
 * Layout:
 *   ┌─────────────────────────────────────────────┐
 *   │  Header (back + title + notification bell)  │
 *   ├──────────┬──────────────────────────────────┤
 *   │ Sidebar  │  Main Content Area               │
 *   │ Nav      │  (changes per section)           │
 *   │          │                                   │
 *   │ • 📊    │  Dashboard · Courses · Music      │
 *   │ • 🎬    │  Products · Portfolio · Analytics │
 *   │ • 🎵    │  Wallet · Messages · Settings     │
 *   │ • 🛒    │                                   │
 *   │ • 🎨    │                                   │
 *   │ • 📈    │                                   │
 *   │ • 💰    │                                   │
 *   │ • 💬    │                                   │
 *   │ • ⚙️    │                                   │
 *   └──────────┴──────────────────────────────────┘
 *
 * Creator gating: Redirects non-creators to / (root) with a toast.
 * Uses user?.is_creator from the Django UserSerializer, with staff and
 * superusers allowed through: the API's seller gate
 * (``marketplace.views.marketplace._can_sell``) and ``IsOwnerOrStaff`` both
 * accept staff, so an owner with no CreatorProfile can manage the Store's
 * products instead of being bounced back to the Storefront.
 */
import React, { useEffect, useState, useCallback } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { isStoreOnly } from '../../services/platformMode';
import useSafeNavigate from '../../hooks/useSafeNavigate';
import { translations } from '../../data/translations';
import { creatorProfileService } from '../../services/api';
import { getUserIdentity } from '../../utils/userIdentity';
// Continuity — the Studio is the WORKSPACE slice of the continuity
// state; it reports which section/media tab the user is on via the
// manager's façade (never appStateStore directly).

import styles from './CreatorStudio.module.css';
import MediaProviderSection from './MediaProviderSection';
import MediaLibrary from './MediaLibrary';
import MediaHub from './MediaHub';
import MyMediaDashboard from './MyMediaDashboard';
import StudioSectionNotFound from './StudioSectionNotFound';
import {
  STUDIO_ROOT, resolveStudioSection, studioSectionPath,
} from './studioRoute';
import WelcomeChecklist from '../WelcomeChecklist';
import { navBadges, formatBadge } from './studioNav';
import { useStudioOverview } from './studioOverview';
import { notifyStudioChanged, onStudioChanged } from './studioEvents';
import CreatorProfileHealth from './CreatorProfileHealth';
import {
  WithdrawModal,
  ProfileEditModal,
  BrandingModal,
  NotificationSettingsModal,
  VerificationModal,
  PasswordChangeModal,
  TalentFormModal,
  JobFormModal,
  EventFormModal,
  AvatarEditModal,
} from './modals';
// Editor-first workspaces — full-viewport creator editors that replace
// the old creation-form modals for the main content types. They share
// one StudioEditorShell and keep the exact same API/save behavior.
import CourseEditor from './editor/CourseEditor';
import CourseTypeModal from './editor/CourseTypeModal';
import MusicEditor from './editor/MusicEditor';
import ProductEditor from './editor/ProductEditor';
import TalentEditor from './editor/TalentEditor';
import JobEditor from './editor/JobEditor';
import EventEditor from './editor/EventEditor';
import CommunityEditor from './editor/CommunityEditor';
import PortfolioEditor from './editor/PortfolioEditor';
import ProductTypeModal from './editor/ProductTypeModal';
import { classNames } from './shared';
import LoadingFallback from '../shared/LoadingFallback';
import {
  DashboardSection,
  CoursesSection,
  MusicSection,
  OrdersSection,
  ProductsSection,
  PortfolioSection,
  AnalyticsSection,
  WalletSection,
  MessagesSection,
  SettingsSection,
  PromotionsSection,
  TalentSection,
  JobsSection,
  EventsSection,
  CommunitiesSection,
  ProposalsSection,
  ContractsSection,
  LevelsBadgesSection,
} from './sections';
import { inlineText } from '../../utils/inlineI18n';
// Heavy sections — lazy-loaded to split the CreatorStudio chunk
const PublicProfileSection = React.lazy(() => import('./sections/PublicProfileSection'));
const AffiliateSection = React.lazy(() => import('./sections/AffiliateSection'));
const IntelligenceSection = React.lazy(() => import('./sections/IntelligenceSection'));
const ProfileSettingsSection = React.lazy(() => import('./sections/ProfileSettingsSection'));
const CompanySection = React.lazy(() => import('./sections/CompanySection'));

// ─── Sidebar config — grouped into categories ─────────────────────────────
// The sidebar renders each category as a labeled block so the 21 sections
// read as: Main · Content · Business · Profile & Settings.

const SIDEBAR_CATEGORIES = [
  {
    id: 'main',
    label: 'Main',
    labelHt: 'Prensipal',
    items: [
      { id: 'dashboard',   icon: 'fa-chart-pie',       label: 'Dashboard',      labelHt: 'Tablodbò' },
      { id: 'levels_badges', icon: 'fa-medal',         label: 'Levels & Badges', labelHt: 'Nivo ak Badge' },
    ],
  },
  {
    id: 'content',
    label: 'Content',
    labelHt: 'Kontni',
    items: [
      { id: 'courses',     icon: 'fa-graduation-cap',   label: 'Courses',       labelHt: 'Kou' },
      { id: 'music',       icon: 'fa-music',            label: 'Music',         labelHt: 'Mizik' },
      { id: 'talent',      icon: 'fa-star',             label: 'Talents',       labelHt: 'Talan' },
      { id: 'jobs',        icon: 'fa-file-signature',   label: 'Jobs',          labelHt: 'Travay' },
      { id: 'events',      icon: 'fa-calendar-check',   label: 'Events',        labelHt: 'Evènman' },
      { id: 'communities', icon: 'fa-users',            label: 'Communities',   labelHt: 'Kominote' },
      { id: 'products',    icon: 'fa-cube',             label: 'Products',      labelHt: 'Pwodwi' },
      { id: 'portfolio',   icon: 'fa-briefcase',        label: 'Portfolio',     labelHt: 'Pòtfolyo' },
      { id: 'media',       icon: 'fa-cloud-upload-alt', label: 'Media',         labelHt: 'Medya' },
    ],
  },
  {
    id: 'business',
    label: 'Business',
    labelHt: 'Biznis',
    items: [
      { id: 'analytics',   icon: 'fa-chart-line',       label: 'Analytics',     labelHt: 'Analitik' },
      { id: 'orders',      icon: 'fa-cart-shopping',    label: 'Orders',        labelHt: 'Lòd' },
      { id: 'wallet',      icon: 'fa-wallet',           label: 'Wallet',        labelHt: 'Bous' },
      { id: 'messages',    icon: 'fa-envelope',         label: 'Messages',      labelHt: 'Mesaj' },
      { id: 'proposals',   icon: 'fa-inbox',            label: 'Proposals',     labelHt: 'Proposal' },
      { id: 'contracts',   icon: 'fa-handshake',        label: 'Contracts',     labelHt: 'Kontra' },
      { id: 'affiliate',   icon: 'fa-handshake',        label: 'Affiliate',     labelHt: 'Afilye' },
      { id: 'promotions',  icon: 'fa-tags',             label: 'Promotions',    labelHt: 'Promosyon' },
      { id: 'intelligence', icon: 'fa-brain',           label: 'Intelligence',  labelHt: 'Intelligence' },
      { id: 'company',     icon: 'fa-building',         label: 'Company',       labelHt: 'Konpanyi' },
    ],
  },
  {
    id: 'profile',
    label: 'Profile & Settings',
    labelHt: 'Pwofil & Anviwònman',
    items: [
      { id: 'public_profile',   icon: 'fa-user-circle', label: 'Public Profile',   labelHt: 'Pwofil Piblik' },
      { id: 'settings',         icon: 'fa-sliders-h',   label: 'Settings',         labelHt: 'Anviwònman' },
      { id: 'profile_settings', icon: 'fa-sliders-h',   label: 'Profile Settings', labelHt: 'Anviwònman Pwofil' },
    ],
  },
];

// Flat list (deep-links, lookups) — category order preserved.
const SIDEBAR_SECTIONS = SIDEBAR_CATEGORIES.flatMap((cat) => cat.items);
const STUDIO_SECTION_IDS = SIDEBAR_SECTIONS.map((section) => section.id);

// Store-only mode: the platform is closed, so Studio offers exactly the
// surface that is still live — the products the Store sells. Every other
// section would render a page whose API answers 503.
const STORE_ONLY_SECTION_ID = 'products';

function studioCategories(storeOnly) {
  if (!storeOnly) return SIDEBAR_CATEGORIES;
  return SIDEBAR_CATEGORIES
    .map((category) => ({
      ...category,
      items: category.items.filter((section) => section.id === STORE_ONLY_SECTION_ID),
    }))
    .filter((category) => category.items.length > 0);
}

// Last studio section + media sub-tab, kept in localStorage so a refresh
// (or a return visit without ?section=) reopens the same place.
const STUDIO_NAV_KEY = 'studio_nav';
function readStudioNav() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STUDIO_NAV_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
function writeStudioNav(nav) {
  try {
    localStorage.setItem(STUDIO_NAV_KEY, JSON.stringify(nav));
  } catch { /* storage unavailable — URL still holds the state */ }
}

// ─── ═══════════════════════════════════════════════════════════════════════
// SECTION COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════
//
// Shared primitives (StatCard, EmptyState, StudioSkeleton, WelcomeHeader,
// QuickActions, PendingActions, and helpers) are now imported from ./shared/
// (Etap 1 refactor — 2026-07-19).

//
// All sections extracted to ./sections/ (Etap 2 refactor — 2026-07-19).
//

// ─── ═══════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════

export default function CreatorStudio({ lang = 'en', showToast, user }) {
  const navigate = useSafeNavigate();
  const t = translations?.[lang] || translations?.en || {};
  const identity = getUserIdentity(user);
  // Store-only: the platform is closed, so Studio offers only Products.
  const storeOnlyMode = isStoreOnly();
  // Deep-link contract:
  //   /studio/<section>          canonical path route (shareable; Back works)
  //   /sheet/studio?section=<id> legacy links (Help, activity feed, CTAs)
  // Both resolve through studioRoute.resolveStudioSection: explicit route →
  // last visited section → dashboard.
  const [searchParams, setSearchParams] = useSearchParams();
  const { pathname } = useLocation();
  const routeParams = useParams();
  const isPathRoute = pathname === STUDIO_ROOT || pathname.startsWith(`${STUDIO_ROOT}/`);
  const requestedSection = routeParams.section || searchParams.get('section') || null;
  const initialRoute = resolveStudioSection(STUDIO_SECTION_IDS, {
    pathSection: routeParams.section,
    querySection: searchParams.get('section'),
    savedSection: readStudioNav().section,
  });
  const [activeSection, setActiveSection] = useState(initialRoute.section);
  const [unknownSection, setUnknownSection] = useState(initialRoute.unknown);
  const [activeMediaTab, setActiveMediaTab] = useState(() => {
    const fromUrl = searchParams.get('mediaTab');
    if (fromUrl) {
      return ['hub', 'provider', 'library'].includes(fromUrl) ? fromUrl : 'hub';
    }
    const saved = readStudioNav();
    return ['hub', 'provider', 'library'].includes(saved.mediaTab) ? saved.mediaTab : 'hub';
  });
  const [mobileSidebar, setMobileSidebar] = useState(false);
  // Adopt whatever the URL points at: first mount, a deep link clicked while
  // the Studio is already mounted, and browser Back/Forward all land here.
  // The URL is therefore the source of truth for navigation history, while
  // the saved section only decides where a bare visit resumes.
  useEffect(() => {
    if (!requestedSection) return;
    const next = resolveStudioSection(STUDIO_SECTION_IDS, {
      pathSection: routeParams.section,
      querySection: searchParams.get('section'),
    });
    setUnknownSection(next.unknown);
    if (!next.unknown) setActiveSection(next.section);
  }, [requestedSection, routeParams.section, searchParams]);

  // Store-only mode has exactly one section: a deep link, a saved section or
  // a Back navigation to anything else lands on Products instead of opening a
  // page whose API is closed.
  useEffect(() => {
    if (storeOnlyMode && activeSection !== STORE_ONLY_SECTION_ID) {
      setActiveSection(STORE_ONLY_SECTION_ID);
      setUnknownSection(false);
    }
  }, [storeOnlyMode, activeSection]);

  // Keep the address in step with the open section. Writes are `replace`
  // (settling state must not flood history); a user click goes through
  // handleSectionChange, which PUSHES so Back returns to the previous
  // section. A dead /studio/<section> URL is left untouched — the
  // not-found panel explains it, and rewriting it would hide the mistake.
  useEffect(() => {
    // A dead URL must not overwrite where the creator actually was.
    if (unknownSection) return;
    writeStudioNav({ section: activeSection, mediaTab: activeMediaTab });

    const next = new URLSearchParams(searchParams);
    if (activeSection === 'media') next.set('mediaTab', activeMediaTab);
    else next.delete('mediaTab');

    if (isPathRoute) {
      // The path is the source of truth on /studio/*; drop the legacy
      // ?section= param so both shapes never disagree.
      next.delete('section');
      if (next.toString() !== searchParams.toString()) {
        setSearchParams(next, { replace: true });
      }
      const target = studioSectionPath(activeSection);
      if (pathname !== target) navigate(target, { replace: true });
      return;
    }

    next.set('section', activeSection);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    activeSection, activeMediaTab, unknownSection, isPathRoute, pathname,
    searchParams, setSearchParams, navigate,
  ]);
  // Modal state — one per section type (replaces placeholder toasts)
  // Course creation never starts with a form: a delivery-type chooser
  // (Teach on Atelnyo / Teach elsewhere) opens first, then the editor.
  const [showCourseTypeModal, setShowCourseTypeModal] = useState(false);
  const [courseTypeChoice, setCourseTypeChoice] = useState('online');
  const [showCourseModal, setShowCourseModal] = useState(false);
  const [showMusicModal, setShowMusicModal] = useState(false);
  // Product creation follows the same editor-first rule: a kind chooser
  // (Digital / Physical / Service) opens first, then the Product Editor.
  const [showProductTypeModal, setShowProductTypeModal] = useState(false);
  const [productKindChoice, setProductKindChoice] = useState('digital');
  const [showProductModal, setShowProductModal] = useState(false);
  // Bumped after every successful create/edit so the open section remounts
  // and refetches its list (the section is already open, so switching to
  // it alone does not reload anything).
  const [sectionVersion, setSectionVersion] = useState(0);
  const bumpSection = useCallback(() => {
    setSectionVersion((v) => v + 1);
    // Every create/update/import flow funnels through here AFTER the server
    // confirmed it, so this is the honest place to invalidate the overview
    // (nav badges, KPI strip, checklist counts).
    notifyStudioChanged();
  }, []);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showBrandingModal, setShowBrandingModal] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [showVerifModal, setShowVerifModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showTalentModal, setShowTalentModal] = useState(false);
  const [showJobModal, setShowJobModal] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [showCommunityEditor, setShowCommunityEditor] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  // Edit state — stores the item being edited + its type
  const [editingItem, setEditingItem] = useState(null);
  const [editingType, setEditingType] = useState(null);

  // ─── Profile data for WelcomeChecklist auto-detection ───────────
  const [profileData, setProfileData] = useState(null);

  // Only creators can access the Studio — plus staff, matching the API's
  // ``_can_sell`` / ``IsOwnerOrStaff`` staff bypass. Non-creators get
  // redirected to / with a helpful toast.
  const isCreator = user?.is_creator === true
    || user?.is_staff === true
    || user?.is_superuser === true;
  // Anonymous users are caught by AuthGate BEFORE this component mounts,
  // but we add an extra safety check here for defense-in-depth.
  const isAnonymous = !user;

  // One aggregated read for the whole shell: published counts for the
  // checklist, actionable nav badges and the dashboard KPI strip all read
  // this shared snapshot (never three separate requests).
  const { data: overview, refresh: refreshOverview } = useStudioOverview(isCreator);

  // The checklist steps say "Publish First …", so these are PUBLISHED
  // counts — a draft must not tick them. The old code counted every owned
  // course, drafts included, and marked the step done too early.
  const coursesCount = overview?.content?.courses?.published || 0;
  const portfolioCount = overview?.content?.portfolio?.published || 0;

  // Keep the numbers honest after real work: refresh when the creator moves
  // between sections and when the tab regains focus (a publish here or in
  // another tab shows up without a reload). Single-flight collapses the
  // burst of calls that navigation can cause.
  useEffect(() => {
    if (!isCreator) { return undefined; }
    const onVisible = () => {
      if (document.visibilityState === 'visible') { refreshOverview(); }
    };
    window.addEventListener('focus', refreshOverview);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', refreshOverview);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isCreator, refreshOverview]);

  useEffect(() => {
    if (isCreator) { refreshOverview(); }
  }, [activeSection, isCreator, refreshOverview]);

  // A mutation that succeeded announces itself (bumpSection, section
  // deletes). Refresh in place instead of waiting for the next navigation.
  useEffect(() => {
    if (!isCreator) { return undefined; }
    return onStudioChanged(() => { refreshOverview(); });
  }, [isCreator, refreshOverview]);

  // Must be declared BEFORE any conditional return (rules-of-hooks)
  const handleSectionChange = useCallback((sectionId) => {
    // Special case: FAQ navigates to the /faq route
    if (sectionId === 'faq') {
      navigate('/faq');
      return;
    }
    setUnknownSection(null);
    setActiveSection(sectionId);
    setMobileSidebar(false);
    // Path routes get a real history entry, so Back moves between sections.
    // The legacy ?section= shape is written by the sync effect above.
    if (isPathRoute) navigate(studioSectionPath(sectionId));
  }, [isPathRoute, navigate]);

  // ─── Edit handler — open modal pre-filled with item data ───────
  const handleEdit = useCallback((item, type) => {
    setEditingItem(item);
    setEditingType(type);
    if (type === 'course') {setShowCourseModal(true);}
    else if (type === 'music') {setShowMusicModal(true);}
    else if (type === 'product') {setShowProductModal(true);}
    else if (type === 'portfolio') {setShowProjectModal(true);}
    else if (type === 'talent') {setShowTalentModal(true);}
    else if (type === 'job') {setShowJobModal(true);}
    else if (type === 'event') {setShowEventModal(true);}
    else if (type === 'community') {setShowCommunityEditor(true);}
  }, []);

  // ─── Create course — ask the delivery question FIRST ───────────
  const handleCreateCourse = useCallback(() => {
    setEditingItem(null);
    setEditingType(null);
    setShowCourseTypeModal(true);
  }, []);

  const handleCourseTypeSelect = useCallback((type) => {
    setCourseTypeChoice(type);
    setShowCourseTypeModal(false);
    setShowCourseModal(true);
  }, []);

  // ─── Create product — ask WHAT is being sold FIRST ────────────
  const handleCreateProduct = useCallback(() => {
    setEditingItem(null);
    setEditingType(null);
    setShowProductTypeModal(true);
  }, []);

  const handleProductTypeSelect = useCallback((kind) => {
    setProductKindChoice(kind);
    setShowProductTypeModal(false);
    setShowProductModal(true);
  }, []);

  const handleCloseEdit = useCallback(() => {
    setEditingItem(null);
    setEditingType(null);
  }, []);

  const handleLogout = useCallback(() => {
    try {
      localStorage.removeItem('access_token');
      localStorage.removeItem('refresh_token');
      localStorage.removeItem('user');
      window.dispatchEvent(new CustomEvent('atelnyo:auth:logout', { detail: { reason: 'user' } }));
    } catch { /* ignore */ }
    navigate('/', { replace: true });
  }, [navigate]);

  // ─── Fetch profile data for WelcomeChecklist auto-detection ───
  useEffect(() => {
    if (!identity.creatorLookupKey || !isCreator) { return; }
    let cancelled = false;

    // Fetch public profile (for completeness, avatar_url, cover_url)
    creatorProfileService.get(identity.creatorLookupKey)
      .then((res) => {
        if (cancelled) { return; }
        setProfileData(res?.data || null);
      })
      .catch(() => { if (!cancelled) { setProfileData(null); } });

    return () => { cancelled = true; };
  }, [identity.creatorLookupKey, isCreator]);

  const badges = navBadges(overview);
  const badgeTitle = (sectionId) => {
    const n = badges[sectionId];
    if (sectionId === 'courses') {
      return lang === 'ht' ? `${n} bouyon` : `${n} drafts`;
    }
    return lang === 'ht' ? `${n} lòd annatant` : `${n} pending orders`;
  };
  useEffect(() => {
    if (user && !isCreator) {
      showToast?.('Only creators can access the Studio. Apply to become a creator!', 'user-lock');
      navigate('/', { replace: true });
    }
  }, [user, isCreator, navigate, showToast]);

  // ─── Early redirect guard ────────────────────────────────────────
  // Shows a redirecting state instead of flashing the full UI before
  // the useEffect fires, so non-creators never see a glimpse of the
  // Studio shell. Also catches anonymous users who might slip past
  // the AuthGate (defense-in-depth).
  if (!user || (user && !isCreator)) {
    return (
      <div className={styles.redirectGuard}>
        <div className={styles.redirectGuardContent}>
          <i className="fas fa-spinner fa-spin" />
          <p>
            {lang === 'ht' ? 'Redireksyon...' : inlineText(lang, 'Redirecting...')}
          </p>
        </div>
      </div>
    );
  }



  // A `/studio/<section>` URL that names a section this Studio no longer
  // has must say so — silently opening the dashboard would make a stale
  // link look like it worked. The address stays visible in the panel.
  if (unknownSection) {
    return (
      <StudioSectionNotFound
        section={unknownSection}
        lang={lang}
        onBack={() => {
          setUnknownSection(null);
          setActiveSection('dashboard');
          navigate(studioSectionPath('dashboard'), { replace: true });
        }}
      />
    );
  }

  // ─── Render active section ───────────────────────────────────────
  const renderSection = () => {
    switch (activeSection) {
      case 'dashboard': return (
        <>
          {/* Welcome Checklist for first-time creators */}
          <WelcomeChecklist
            lang={lang}
            showToast={showToast}
            profileData={profileData}
            coursesCount={coursesCount}
            portfolioCount={portfolioCount}
            onNavigate={handleSectionChange}
            onOpenModal={(type) => {
              if (type === 'course') {handleCreateCourse();}
              else if (type === 'project') {setShowProjectModal(true);}
              else if (type === 'withdraw') {setShowWithdrawModal(true);}
            }}
          />
          <DashboardSection
            lang={lang}
            t={t}
            showToast={showToast}
            setShowCourseModal={handleCreateCourse}
            setShowProductModal={handleCreateProduct}
            setShowProjectModal={setShowProjectModal}
            setActiveSection={handleSectionChange}
            user={user}
            profileData={profileData}
          />
        </>
      );
      case 'levels_badges': return (
        <LevelsBadgesSection
          lang={lang}
          t={t}
          user={user}
        />
      );
      case 'company':    return <CompanySection lang={lang} t={t} showToast={showToast} />;
      case 'courses':   return <CoursesSection key={sectionVersion} lang={lang} t={t} showToast={showToast} setShowCourseModal={handleCreateCourse} onEdit={(item) => handleEdit(item, 'course')} />;
      case 'talent':    return <TalentSection key={sectionVersion} lang={lang} t={t} showToast={showToast} setShowTalentModal={setShowTalentModal} onEdit={(item) => handleEdit(item, 'talent')} />;
      case 'jobs':      return <JobsSection key={sectionVersion} lang={lang} t={t} showToast={showToast} setShowJobModal={setShowJobModal} onEdit={(item) => handleEdit(item, 'job')} />;
      case 'events':    return <EventsSection key={sectionVersion} lang={lang} t={t} showToast={showToast} setShowEventModal={setShowEventModal} onEdit={(item) => handleEdit(item, 'event')} user={user} />;
      case 'communities': return <CommunitiesSection key={sectionVersion} lang={lang} t={t} showToast={showToast} user={user} setShowCommunityEditor={setShowCommunityEditor} onEdit={(item) => handleEdit(item, 'community')} />;
      case 'proposals': return <ProposalsSection lang={lang} t={t} showToast={showToast} />;
      case 'contracts': return <ContractsSection lang={lang} t={t} showToast={showToast} user={user} />;
      case 'music':     return <MusicSection key={sectionVersion} lang={lang} t={t} showToast={showToast} setShowMusicModal={setShowMusicModal} onEdit={(item) => handleEdit(item, 'music')} />;
      case 'media':     return (
        <div className={styles.mediaView}>
          <MyMediaDashboard
            lang={lang}
            user={user}
            showToast={showToast}
            setActiveSection={setActiveSection}
          />
          <div className={styles.mediaTabs}>
            <button
              type="button"
              className={`${styles.mediaTabBtn} ${activeMediaTab === 'hub' ? styles.mediaTabBtnActive : ''}`}
              onClick={() => setActiveMediaTab('hub')}
            >
              <i className="fas fa-photo-video" aria-hidden="true" />
              {t.studio_media_hub || 'Media Hub'}
            </button>
            <button
              type="button"
              className={`${styles.mediaTabBtn} ${activeMediaTab === 'provider' ? styles.mediaTabBtnActive : ''}`}
              onClick={() => setActiveMediaTab('provider')}
            >
              <i className="fas fa-cloud" aria-hidden="true" />
              {t.studio_media_providers || 'Provider Center'}
            </button>
            <button
              type="button"
              className={`${styles.mediaTabBtn} ${activeMediaTab === 'library' ? styles.mediaTabBtnActive : ''}`}
              onClick={() => setActiveMediaTab('library')}
            >
              <i className="fas fa-photo-video" aria-hidden="true" />
              {t.studio_media_library || 'Media Library'}
            </button>
          </div>
          {activeMediaTab === 'hub' ? (
            <MediaHub
              lang={lang}
              showToast={showToast}
              user={user}
              onNavigateToProvider={() => setActiveMediaTab('provider')}
              onNavigateToLibrary={() => setActiveMediaTab('library')}
            />
          ) : activeMediaTab === 'provider' ? (
            <MediaProviderSection lang={lang} showToast={showToast} />
          ) : (
            <MediaLibrary lang={lang} showToast={showToast} user={user} />
          )}
        </div>
      );
      case 'products':  return <ProductsSection key={sectionVersion} lang={lang} t={t} showToast={showToast} setShowProductModal={handleCreateProduct} onEdit={(item) => handleEdit(item, 'product')} />;
      case 'portfolio': return <PortfolioSection key={sectionVersion} lang={lang} t={t} showToast={showToast} setShowProjectModal={setShowProjectModal} onEdit={(item) => handleEdit(item, 'portfolio')} />;
      case 'analytics': return <AnalyticsSection lang={lang} t={t} showToast={showToast} />;
      case 'orders':    return <OrdersSection lang={lang} t={t} />;
      case 'wallet':    return <WalletSection lang={lang} t={t} showToast={showToast} setShowWithdrawModal={setShowWithdrawModal} user={user} />;
      case 'public_profile': return (
        <>
          <CreatorProfileHealth lang={lang} showToast={showToast} user={user} />
          <PublicProfileSection lang={lang} t={t} showToast={showToast} user={user} />
        </>
      );
      case 'messages':  return <MessagesSection lang={lang} t={t} showToast={showToast} />;
      case 'settings':  return <SettingsSection lang={lang} t={t} showToast={showToast} user={user} setShowProfileModal={setShowProfileModal} setShowPasswordModal={setShowPasswordModal} setShowBrandingModal={setShowBrandingModal} setShowNotifModal={setShowNotifModal} setShowVerifModal={setShowVerifModal} />;      case 'affiliate':  return <AffiliateSection lang={lang} t={t} showToast={showToast} />;
      case 'promotions': return <PromotionsSection lang={lang} t={t} showToast={showToast} />;
      case 'intelligence': return <IntelligenceSection lang={lang} t={t} showToast={showToast} onEdit={(item) => handleEdit(item, 'course')} />;
      case 'profile_settings': return <ProfileSettingsSection lang={lang} t={t} showToast={showToast} user={user} />;
      default:          return <DashboardSection lang={lang} t={t} showToast={showToast} />;
    }
  };

  const tStudio = (en, ht) => lang === 'ht' ? (ht || en) : en;

  // ─── Render ──────────────────────────────────────────────────────
  return (
    <>
      <div className={styles.shell} data-creator-studio>
        {/* Header */}
        <header className={styles.header}>
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label={t.common_back || 'Back'}
            className={styles.headerBackBtn}
          >
            <i className="fas fa-arrow-left" aria-hidden="true" />
            <span>{t.common_back || 'Back'}</span>
          </button>
          <div className={styles.headerTitle}>
            <i className="fas fa-crown" aria-hidden="true" />
            <h1>
              {tStudio('Creator Studio', 'Kreyatè Studio')}
            </h1>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.headerBurger}
              onClick={() => setMobileSidebar((v) => !v)}
              aria-label={mobileSidebar ? 'Close menu' : 'Open menu'}
              title={mobileSidebar ? 'Close menu' : 'Open menu'}
            >
              <i className={`fas ${mobileSidebar ? 'fa-times' : 'fa-bars'}`} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Mobile sidebar overlay */}
        {mobileSidebar && (
          <div
            className={styles.overlay}
            onClick={() => setMobileSidebar(false)}
            aria-hidden="true"
          />
        )}

        {/* Sidebar */}
        <nav
          className={classNames(
            styles.sidebar,
            mobileSidebar && styles.sidebarMobileOpen,
          )}
          aria-label="Creator Studio navigation"
        >
          <div className={styles.sidebarUser}>
            <div className={styles.sidebarAvatar}>
              {profileData?.avatar_url ? (
                <img
                  className={styles.sidebarAvatarImg}
                  src={profileData.avatar_url}
                  alt={identity.displayName || 'Creator'}
                  onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.parentElement.textContent = identity.initial; }}
                />
              ) : (
                identity.initial
              )}
              <button
                type="button"
                className={styles.sidebarAvatarEdit}
                onClick={() => setShowAvatarModal(true)}
                aria-label={lang === 'ht' ? 'Chanje foto profile' : inlineText(lang, 'Change profile photo')}
                title={lang === 'ht' ? 'Chanje foto' : inlineText(lang, 'Change photo')}
              >
                <i className="fas fa-camera" aria-hidden="true" />
              </button>
            </div>
            <div className={styles.sidebarUserInfo}>
              <div className={styles.sidebarUsername}>
                {identity.displayName || 'Creator'}
              </div>
              <div className={styles.sidebarRole}>
                <i className="fas fa-check-circle" aria-hidden="true" />{' '}
                {tStudio('Creator', 'Kreyatè')}
              </div>
            </div>
          </div>

          <ul className={styles.nav} role="tablist" aria-label="Studio sections">
            {studioCategories(storeOnlyMode).map((category) => (
              <li key={category.id} className={styles.navCategory} role="presentation">
                <div className={styles.navCategoryLabel}>
                  {lang === 'ht' ? category.labelHt : category.label}
                </div>
                <ul className={styles.navCategoryList} role="presentation">
                  {category.items.map((section) => (
                    <li key={section.id} role="none">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeSection === section.id}
                        className={classNames(
                          styles.navItem,
                          activeSection === section.id && styles.navItemActive,
                        )}
                        onClick={() => handleSectionChange(section.id)}
                      >
                        <i className={`fas ${section.icon}`} aria-hidden="true" />
                        <span>{lang === 'ht' ? section.labelHt : section.label}</span>
                        {formatBadge(badges[section.id]) && (
                          <em
                            className={styles.navBadge}
                            title={badgeTitle(section.id)}
                          >
                            {formatBadge(badges[section.id])}
                          </em>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          {/* Sidebar footer — logout + version */}
          <div className={styles.sidebarFooter}>
            <button
              type="button"
              className={styles.logoutBtn}
              onClick={handleLogout}
              title={lang === 'ht' ? 'Dekonekte' : inlineText(lang, 'Sign Out')}
            >
              <i className="fas fa-sign-out-alt" aria-hidden="true" />
              <span>{lang === 'ht' ? 'Dekonekte' : inlineText(lang, 'Sign Out')}</span>
            </button>
            <div className={styles.versionInfo}>Atelnyo · Creator Studio</div>
          </div>
        </nav>

        {/* Main Content */}
        <main
          className={styles.main}
          role="tabpanel"
          aria-label={activeSection}
        >
          <div className={styles.mainInner} key={activeSection}>
            {/* Section components are code-split (company, intelligence,
                public profile…). The fallback keeps a deadline so a slow or
                hung chunk shows an explanation + reload, not a bare spinner. */}
            <React.Suspense fallback={<LoadingFallback lang={lang} />}>
              {renderSection()}
            </React.Suspense>
          </div>
        </main>
      </div>

        {/* ─── Modals ──────────────────────────────────────────────── */}
        {/* Modals keep the studio's blue/indigo theme: they mount as
            siblings of the shell div, so they need the same data-
            creator-studio scope or they fall back to the global rose
            primary (visible as pink hover/focus on inputs). */}
        <div data-creator-studio>
        {showCourseModal && (
          <CourseEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowCourseModal(false); handleCloseEdit(); }}
            onSuccess={() => { setShowCourseModal(false); handleCloseEdit(); setActiveSection('courses'); bumpSection(); }}
            onSaved={bumpSection}
            item={editingType === 'course' ? editingItem : null}
            deliveryType={courseTypeChoice}
          />
        )}
        {showCourseTypeModal && (
          <CourseTypeModal
            lang={lang}
            onClose={() => setShowCourseTypeModal(false)}
            onSelect={handleCourseTypeSelect}
          />
        )}
        {showMusicModal && (
          <MusicEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowMusicModal(false); handleCloseEdit(); }}
            onSuccess={() => { setShowMusicModal(false); handleCloseEdit(); setActiveSection('music'); bumpSection(); }}
            onSaved={bumpSection}
            item={editingType === 'music' ? editingItem : null}
          />
        )}
        {showProductModal && (
          <ProductEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowProductModal(false); handleCloseEdit(); }}
            onSuccess={() => { setShowProductModal(false); handleCloseEdit(); setActiveSection('products'); bumpSection(); }}
            onImported={bumpSection}
            onSaved={bumpSection}
            item={editingType === 'product' ? editingItem : null}
            kind={productKindChoice}
          />
        )}
        {showProductTypeModal && (
          <ProductTypeModal
            lang={lang}
            onClose={() => setShowProductTypeModal(false)}
            onSelect={handleProductTypeSelect}
          />
        )}
        {showProjectModal && (
          <PortfolioEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowProjectModal(false); handleCloseEdit(); }}
            onSuccess={() => { setShowProjectModal(false); handleCloseEdit(); setActiveSection('portfolio'); bumpSection(); }}
            onSaved={bumpSection}
            item={editingType === 'portfolio' ? editingItem : null}
          />
        )}
        {showWithdrawModal && (
          <WithdrawModal
            lang={lang}
            showToast={showToast}
            onClose={() => setShowWithdrawModal(false)}
            onSuccess={() => { notifyStudioChanged(); setActiveSection('wallet'); }}
            onOpenVerification={() => {
              // KYC gate → hand off to the verification modal (which has
              // the submission form). Close the withdraw modal so the two
              // don't stack; reopening Withdraw re-checks status on mount.
              setShowWithdrawModal(false);
              setShowVerifModal(true);
            }}
          />
        )}
        {showProfileModal && (
          <ProfileEditModal
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => setShowProfileModal(false)}
            onSuccess={() => { setActiveSection('settings'); }}
          />
        )}
        {showBrandingModal && (
          <BrandingModal
            lang={lang}
            showToast={showToast}
            onClose={() => setShowBrandingModal(false)}
            onSuccess={() => { setActiveSection('settings'); }}
          />
        )}
        {showNotifModal && (
          <NotificationSettingsModal
            lang={lang}
            showToast={showToast}
            onClose={() => setShowNotifModal(false)}
            onSuccess={() => { setActiveSection('settings'); }}
          />
        )}
        {showVerifModal && (
          <VerificationModal
            lang={lang}
            showToast={showToast}
            onClose={() => setShowVerifModal(false)}
            onSuccess={() => { setActiveSection('settings'); }}
          />
        )}
        {showPasswordModal && (
          <PasswordChangeModal
            lang={lang}
            showToast={showToast}
            onClose={() => setShowPasswordModal(false)}
          />
        )}
        {showAvatarModal && (
          <AvatarEditModal
            lang={lang}
            showToast={showToast}
            currentAvatarUrl={profileData?.avatar_url}
            userName={identity.displayName}
            onClose={() => setShowAvatarModal(false)}
            onSuccess={(newUrl) => {
              // Mete ajou avatar nan profileData san re-fetch
              setProfileData((prev) => prev ? { ...prev, avatar_url: newUrl } : prev);
            }}
          />
        )}
        {showTalentModal && (
          <TalentEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowTalentModal(false); handleCloseEdit(); }}
            onSuccess={() => { setShowTalentModal(false); handleCloseEdit(); setActiveSection('talent'); bumpSection(); }}
            onSaved={bumpSection}
            item={editingType === 'talent' ? editingItem : null}
          />
        )}
        {showJobModal && (
          <JobEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowJobModal(false); handleCloseEdit(); }}
            onSuccess={() => { setShowJobModal(false); handleCloseEdit(); setActiveSection('jobs'); bumpSection(); }}
            onSaved={bumpSection}
            item={editingType === 'job' ? editingItem : null}
          />
        )}
        {showEventModal && (
          <EventEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowEventModal(false); handleCloseEdit(); }}
            onSuccess={() => { setShowEventModal(false); handleCloseEdit(); setActiveSection('events'); bumpSection(); }}
            onSaved={bumpSection}
            item={editingType === 'event' ? editingItem : null}
          />
        )}
        {showCommunityEditor && (
          <CommunityEditor
            lang={lang}
            showToast={showToast}
            user={user}
            onClose={() => { setShowCommunityEditor(false); handleCloseEdit(); }}
            onSuccess={() => { setShowCommunityEditor(false); handleCloseEdit(); setActiveSection('communities'); bumpSection(); }}
            onSaved={bumpSection}
            item={editingType === 'community' ? editingItem : null}
          />
        )}
        </div>
    </>
  );
}
