// Intercept all fetch requests to ensure session cookies are sent and redirect to login on 401
const originalFetch = window.fetch;
let onUnauthorizedCallback = null;

window.fetch = async function (input, init) {
  init = init || {};
  if (!init.credentials) {
    init.credentials = 'same-origin';
  }

  const response = await originalFetch(input, init);
  const url = typeof input === 'string' ? input : (input && input.url ? input.url : '');

  if (
    response.status === 401 &&
    !url.includes('/api/auth/') &&
    !url.endsWith('/health') &&
    typeof onUnauthorizedCallback === 'function'
  ) {
    onUnauthorizedCallback();
  }

  return response;
};

document.addEventListener('DOMContentLoaded', () => {
  // Navigation elements
  const navButtons = document.querySelectorAll('.nav-btn');
  const tabContents = document.querySelectorAll('.tab-content');
  const pageTitle = document.getElementById('page-title');
  const refreshStatsBtn = document.getElementById('refresh-stats-btn');

  // Health & Server Stats elements
  const healthIndicator = document.getElementById('health-indicator');
  const healthText = document.getElementById('health-text');
  const envNode = document.getElementById('env-node');
  const envMemory = document.getElementById('env-memory');

  const statCollections = document.getElementById('stat-collections');
  const statDocuments = document.getElementById('stat-documents');
  const statChunks = document.getElementById('stat-chunks');
  const statStorage = document.getElementById('stat-storage');
  const statMcpCalls = document.getElementById('stat-mcp-calls');
  const statCardMcpCalls = document.getElementById('stat-card-mcp-calls');

  // Copy MCP Connection Button
  const copyMcpUriBtn = document.getElementById('copy-mcp-uri');

  // Collections Tab elements
  const collectionsList = document.getElementById('collections-list');
  const collectionsDetailView = document.getElementById('collection-details');
  const backToCollectionsBtn = document.getElementById('back-to-collections-btn');
  const detailDisplayName = document.getElementById('detail-display-name');
  const detailSlug = document.getElementById('detail-slug');
  const detailPrivateBadge = document.getElementById('detail-private-badge');
  const detailDescription = document.getElementById('detail-description');

  // Collection details internal tabs
  const detailTabBtns = document.querySelectorAll('.detail-tab-btn');
  const detailTabContents = document.querySelectorAll('.detail-tab-content');

  // Documents list elements
  const documentsTableBody = document.getElementById('documents-table-body');
  const docsEmptyState = document.getElementById('docs-empty-state');

  // Ingest/Upload elements
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const uploadForm = document.getElementById('upload-form');
  const uploadTitleInput = document.getElementById('upload-title');
  const selectedFileName = document.getElementById('selected-file-name');
  const selectedFileSize = document.getElementById('selected-file-size');
  const cancelUploadBtn = document.getElementById('cancel-upload-btn');
  const startIngestBtn = document.getElementById('start-ingest-btn');

  const ingestProgressBox = document.getElementById('ingest-progress-box');
  const ingestProgressFill = document.getElementById('ingest-progress-fill');
  const ingestStatusText = document.getElementById('ingest-status-text');

  // Modals elements
  const createCollectionModal = document.getElementById('create-collection-modal');
  const openCreateModalBtn = document.getElementById('open-create-modal-btn');
  const closeCreateModalBtn = document.getElementById('close-create-modal-btn');
  const cancelCreateModalBtn = document.getElementById('cancel-create-modal-btn');
  const createCollectionForm = document.getElementById('create-collection-form');
  const createColError = document.getElementById('create-col-error');

  // Edit Modal elements
  const editCollectionModal = document.getElementById('edit-collection-modal');
  const editCollectionForm = document.getElementById('edit-collection-form');
  const editColId = document.getElementById('edit-col-id');
  const editColDisplayName = document.getElementById('edit-col-display-name');
  const editColName = document.getElementById('edit-col-name');
  const editColDescription = document.getElementById('edit-col-description');
  const editColPrivate = document.getElementById('edit-col-private');
  const editColError = document.getElementById('edit-col-error');
  const closeEditModalBtn = document.getElementById('close-edit-modal-btn');
  const cancelEditModalBtn = document.getElementById('cancel-edit-modal-btn');
  const editCollectionDetailsBtn = document.getElementById('edit-collection-details-btn');

  const chunksPreviewModal = document.getElementById('chunks-preview-modal');
  const closeChunksModalBtn = document.getElementById('close-chunks-modal-btn');
  const chunksModalTitle = document.getElementById('chunks-modal-title');
  const chunksLoading = document.getElementById('chunks-loading');
  const chunksList = document.getElementById('chunks-list');

  // Search Sandbox elements
  const searchCollectionSelect = document.getElementById('search-collection-select');
  const searchLimitInput = document.getElementById('search-limit');
  const searchSimilarityInput = document.getElementById('search-similarity');
  const searchQueryInput = document.getElementById('search-query-input');
  const searchPlaygroundForm = document.getElementById('search-playground-form');
  const searchResultsPanel = document.getElementById('search-results-panel');
  const resultsCount = document.getElementById('results-count');
  const resultsList = document.getElementById('results-list');

  // State Management
  let activeCollection = null; // Stores currently opened collection details
  let selectedFile = null;

  // Initialize lucide icons at load
  lucide.createIcons();

  // Auth & Account elements
  const authScreen = document.getElementById('auth-screen');
  const appContainer = document.getElementById('app-container');
  const authLoading = document.getElementById('auth-loading');
  const adminLoginForm = document.getElementById('admin-login-form');
  const loginUsernameInput = document.getElementById('login-username');
  const loginPasswordInput = document.getElementById('login-password');
  const loginError = document.getElementById('login-error');
  const loginSubmitBtn = document.getElementById('login-submit-btn');

  const adminSetupForm = document.getElementById('admin-setup-form');
  const setupUsernameInput = document.getElementById('setup-username');
  const setupEmailInput = document.getElementById('setup-email');
  const setupPasswordInput = document.getElementById('setup-password');
  const setupPasswordConfirmInput = document.getElementById('setup-password-confirm');
  const setupError = document.getElementById('setup-error');
  const setupSubmitBtn = document.getElementById('setup-submit-btn');

  const adminUsernameDisplay = document.getElementById('admin-username-display');
  const adminRoleDisplay = document.getElementById('admin-role-display');
  const logoutBtn = document.getElementById('logout-btn');
  const openChangePasswordBtn = document.getElementById('open-change-password-btn');

  const changePasswordModal = document.getElementById('change-password-modal');
  const closeChangePasswordModalBtn = document.getElementById('close-change-password-modal-btn');
  const cancelChangePasswordBtn = document.getElementById('cancel-change-password-btn');
  const changePasswordForm = document.getElementById('change-password-form');
  const cpCurrentPassword = document.getElementById('cp-current-password');
  const cpNewPassword = document.getElementById('cp-new-password');
  const cpConfirmPassword = document.getElementById('cp-confirm-password');
  const changePasswordError = document.getElementById('change-password-error');
  const changePasswordSuccess = document.getElementById('change-password-success');

  let currentAdminUser = null;
  let healthIntervalId = null;

  function showAuthScreen(needsSetup) {
    currentAdminUser = null;
    if (healthIntervalId) {
      clearInterval(healthIntervalId);
      healthIntervalId = null;
    }
    appContainer.classList.add('hidden');
    authScreen.classList.remove('hidden');
    authLoading.classList.add('hidden');

    if (needsSetup) {
      adminLoginForm.classList.add('hidden');
      adminSetupForm.classList.remove('hidden');
      setupError.classList.add('hidden');
      setTimeout(() => setupUsernameInput && setupUsernameInput.focus(), 50);
    } else {
      adminSetupForm.classList.add('hidden');
      adminLoginForm.classList.remove('hidden');
      loginError.classList.add('hidden');
      loginPasswordInput.value = '';
      setTimeout(() => loginUsernameInput && loginUsernameInput.focus(), 50);
    }
    lucide.createIcons();
  }

  function showDashboard(user) {
    currentAdminUser = user;
    if (adminUsernameDisplay) adminUsernameDisplay.innerText = user.username || 'admin';
    if (adminRoleDisplay) adminRoleDisplay.innerText = user.role === 'admin' ? 'Admin' : user.role;

    authScreen.classList.add('hidden');
    appContainer.classList.remove('hidden');
    lucide.createIcons();

    checkHealth();
    loadStats();
    if (!healthIntervalId) {
      healthIntervalId = setInterval(checkHealth, 10000);
    }
  }

  onUnauthorizedCallback = () => {
    if (!authScreen.classList.contains('hidden')) return;
    showAuthScreen(false);
  };

  async function initAuthSession() {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      if (data.authenticated && data.user && data.user.role === 'admin') {
        showDashboard(data.user);
      } else {
        showAuthScreen(Boolean(data.needsSetup));
        if (data.authenticated && data.user && data.user.role !== 'admin') {
          loginError.innerText = `Signed in as '${data.user.username}' (standard user). Please sign in with an administrator account.`;
          loginError.classList.remove('hidden');
        }
      }
    } catch (err) {
      showAuthScreen(false);
      loginError.innerText = 'Unable to reach server. Please check that the backend is running.';
      loginError.classList.remove('hidden');
    }
  }

  if (adminLoginForm) {
    adminLoginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      loginError.classList.add('hidden');
      loginSubmitBtn.disabled = true;

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: loginUsernameInput.value.trim(),
            password: loginPasswordInput.value,
            adminOnly: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          loginError.innerText = data.error || 'Login failed.';
          loginError.classList.remove('hidden');
        } else {
          loginPasswordInput.value = '';
          showDashboard(data.user);
        }
      } catch (err) {
        loginError.innerText = 'Network error while signing in.';
        loginError.classList.remove('hidden');
      } finally {
        loginSubmitBtn.disabled = false;
      }
    });
  }

  if (adminSetupForm) {
    adminSetupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setupError.classList.add('hidden');

      if (setupPasswordInput.value !== setupPasswordConfirmInput.value) {
        setupError.innerText = 'Passwords do not match.';
        setupError.classList.remove('hidden');
        return;
      }

      setupSubmitBtn.disabled = true;
      try {
        const res = await fetch('/api/auth/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: setupUsernameInput.value.trim(),
            email: setupEmailInput.value.trim() || null,
            password: setupPasswordInput.value,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setupError.innerText = data.error || 'Failed to create admin account.';
          setupError.classList.remove('hidden');
        } else {
          setupPasswordInput.value = '';
          setupPasswordConfirmInput.value = '';
          showDashboard(data.user);
        }
      } catch (err) {
        setupError.innerText = 'Network error while creating admin account.';
        setupError.classList.remove('hidden');
      } finally {
        setupSubmitBtn.disabled = false;
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch {}
      showAuthScreen(false);
    });
  }

  function closeChangePasswordModal() {
    changePasswordModal.classList.add('hidden');
    changePasswordForm.reset();
    changePasswordError.classList.add('hidden');
    changePasswordSuccess.classList.add('hidden');
  }

  if (openChangePasswordBtn) {
    openChangePasswordBtn.addEventListener('click', () => {
      changePasswordForm.reset();
      changePasswordError.classList.add('hidden');
      changePasswordSuccess.classList.add('hidden');
      changePasswordModal.classList.remove('hidden');
    });
  }
  if (closeChangePasswordModalBtn) closeChangePasswordModalBtn.addEventListener('click', closeChangePasswordModal);
  if (cancelChangePasswordBtn) cancelChangePasswordBtn.addEventListener('click', closeChangePasswordModal);
  if (changePasswordModal) {
    changePasswordModal.addEventListener('click', (e) => {
      if (e.target === changePasswordModal) closeChangePasswordModal();
    });
  }

  if (changePasswordForm) {
    changePasswordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      changePasswordError.classList.add('hidden');
      changePasswordSuccess.classList.add('hidden');

      if (cpNewPassword.value !== cpConfirmPassword.value) {
        changePasswordError.innerText = 'New passwords do not match.';
        changePasswordError.classList.remove('hidden');
        return;
      }

      try {
        const res = await fetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword: cpCurrentPassword.value,
            newPassword: cpNewPassword.value,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          changePasswordError.innerText = data.error || 'Failed to update password.';
          changePasswordError.classList.remove('hidden');
        } else {
          changePasswordSuccess.innerText = 'Password updated successfully.';
          changePasswordSuccess.classList.remove('hidden');
          changePasswordForm.reset();
          setTimeout(closeChangePasswordModal, 1200);
        }
      } catch (err) {
        changePasswordError.innerText = 'Network error while updating password.';
        changePasswordError.classList.remove('hidden');
      }
    });
  }

  // Dynamically populate server port and MCP URI based on the current location
  const mcpConnectionUri = document.getElementById('mcp-connection-uri');
  const mcpBadgeText = document.getElementById('mcp-badge-text');
  if (mcpConnectionUri) {
    mcpConnectionUri.innerText = `${window.location.origin}/api/mcp`;
  }
  if (mcpBadgeText) {
    const defaultPort = window.location.protocol === 'https:' ? '443' : '80';
    const portLabel = window.location.port ? `Port ${window.location.port}` : (window.location.protocol === 'https:' ? 'HTTPS' : `Port ${defaultPort}`);
    mcpBadgeText.innerText = `MCP Active (${portLabel})`;
  }

  /* ==========================================
     Tab Navigation Controller
     ========================================== */
  navButtons.forEach(button => {
    button.addEventListener('click', () => {
      const targetTab = button.dataset.tab;

      // Update Active Navigation Button
      navButtons.forEach(btn => btn.classList.remove('active'));
      button.classList.add('active');

      // Update View Visibility
      tabContents.forEach(content => {
        content.classList.remove('active');
        if (content.id === `tab-${targetTab}`) {
          content.classList.add('active');
        }
      });

      // Update Header Text
      pageTitle.innerText = button.querySelector('span').innerText;

      // Handle custom tab load logic
      if (targetTab === 'overview') {
        loadStats();
      } else if (targetTab === 'collections') {
        loadCollections();
      } else if (targetTab === 'search') {
        populateSearchSelect();
      } else if (targetTab === 'mcp-logs') {
        loadMcpLogsView();
      } else if (targetTab === 'users') {
        loadUsersView();
      }
    });
  });

  if (statCardMcpCalls) {
    statCardMcpCalls.addEventListener('click', () => {
      const mcpLogsNavBtn = document.querySelector('.nav-btn[data-tab="mcp-logs"]');
      if (mcpLogsNavBtn) mcpLogsNavBtn.click();
    });
  }

  // Handle Inner Details Tabs
  detailTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      detailTabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      const targetDetailTab = btn.dataset.detailTab;
      detailTabContents.forEach(content => {
        content.classList.remove('active');
        if (content.id === `detail-tab-${targetDetailTab}`) {
          content.classList.add('active');
        }
      });

      if (targetDetailTab === 'docs' && activeCollection) {
        loadDocuments(activeCollection.id);
      }
    });
  });

  /* ==========================================
     Health Verification & System Stats API
     ========================================== */
  async function checkHealth() {
    try {
      const response = await fetch('/api/health');
      const data = await response.json();

      if (data.status === 'healthy') {
        healthIndicator.className = 'status-indicator online';
        healthText.innerText = 'Connected to Database';
      } else {
        healthIndicator.className = 'status-indicator offline';
        healthText.innerText = 'Service Degraded';
      }
      
      envNode.innerText = data.services?.embeddingModel?.name ? 'v20 (ONNX Active)' : 'v20';
    } catch (err) {
      healthIndicator.className = 'status-indicator offline';
      healthText.innerText = 'Database Offline';
    }
  }

  async function loadStats() {
    try {
      const response = await fetch('/api/stats');
      const data = await response.json();

      statCollections.innerText = data.collectionsCount;
      statDocuments.innerText = data.documentsCount;
      statChunks.innerText = data.chunksCount;
      if (statMcpCalls && typeof data.mcpCallsLast7Days === 'number') {
        statMcpCalls.innerText = data.mcpCallsLast7Days;
      }
      
      // Format Storage KB vs MB
      const storageKB = (data.totalStorageBytes / 1024).toFixed(1);
      if (Number(storageKB) > 1024) {
        statStorage.innerText = `${(Number(storageKB) / 1024).toFixed(2)} MB`;
      } else {
        statStorage.innerText = `${storageKB} KB`;
      }

      // Memory usage
      const memoryMB = Math.round(data.memoryUsage.rss / 1024 / 1024);
      envMemory.innerText = `${memoryMB} MB`;
    } catch (err) {
      console.error("Failed to load statistics:", err);
    }
  }

  // Kick off authentication check (loads dashboard data only after admin login)
  initAuthSession();

  refreshStatsBtn.addEventListener('click', () => {
    checkHealth();
    loadStats();
    const mcpLogsTab = document.getElementById('tab-mcp-logs');
    if (mcpLogsTab && mcpLogsTab.classList.contains('active')) {
      loadMcpLogsView();
    }
  });

  // Copy MCP URI Box
  copyMcpUriBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(`${window.location.origin}/api/mcp`);
    
    // Change Icon to Checkmark
    copyMcpUriBtn.innerHTML = '<i data-lucide="check" style="color: var(--accent-green)"></i>';
    lucide.createIcons();

    setTimeout(() => {
      copyMcpUriBtn.innerHTML = '<i data-lucide="copy"></i>';
      lucide.createIcons();
    }, 2000);
  });

  /* ==========================================
     Collections CRUD Functions
     ========================================== */
  async function loadCollections() {
    // Hide details view, show grid list
    collectionsDetailView.classList.add('hidden');
    collectionsList.classList.remove('hidden');

    collectionsList.innerHTML = `
      <div class="loading-spinner">
        <i data-lucide="loader-2" class="spin"></i>
        <span>Loading collections...</span>
      </div>
    `;
    lucide.createIcons();

    try {
      const response = await fetch('/api/collections');
      const collections = await response.json();

      if (collections.length === 0) {
        collectionsList.innerHTML = `
          <div class="empty-state" style="grid-column: 1/-1">
            <i data-lucide="folder-warning"></i>
            <p>No document collections created yet.</p>
            <button class="btn btn-primary" onclick="document.getElementById('open-create-modal-btn').click()" style="margin-top: 14px">
              Create a Collection
            </button>
          </div>
        `;
        lucide.createIcons();
        return;
      }

      collectionsList.innerHTML = '';
      collections.forEach(col => {
        const colSizeKB = ((col.totalStorageBytes || 0) / 1024).toFixed(1);
        const colSizeStr = Number(colSizeKB) > 1024 
          ? `${(Number(colSizeKB) / 1024).toFixed(1)} MB` 
          : `${colSizeKB} KB`;

        const card = document.createElement('div');
        card.className = 'collection-card';
        card.innerHTML = `
          <div class="col-card-header">
            <h4 class="col-card-title">${col.displayName}</h4>
            <div class="col-card-badges">
              ${col.isPrivate ? `<span class="badge-private" title="Registered users only"><i data-lucide="lock" style="width: 11px; height: 11px;"></i> Private</span>` : ''}
              <span class="col-card-slug">${col.name}</span>
            </div>
          </div>
          <p class="col-card-desc">${col.description || 'No description provided.'}</p>
          <div class="col-card-footer">
            <div class="col-card-stats">
              <span class="col-stat" title="Total documents in collection">
                <i data-lucide="file-text"></i> ${col.documentCount}
              </span>
              <span class="col-stat" title="Total vectorized chunks">
                <i data-lucide="database"></i> ${col.chunkCount}
              </span>
              <span class="col-stat" title="Total collection storage size">
                <i data-lucide="hard-drive"></i> ${colSizeStr}
              </span>
              ${col.ownerUsername ? `<span class="col-stat" title="Collection owner"><i data-lucide="user"></i> ${col.ownerUsername}</span>` : ''}
            </div>
            <div class="col-card-actions">
              <button class="col-btn-edit" title="Edit collection" data-id="${col.id}">
                <i data-lucide="edit-3"></i>
              </button>
              <button class="col-btn-delete" title="Delete collection" data-id="${col.id}">
                <i data-lucide="trash-2"></i>
              </button>
            </div>
          </div>
        `;

        // Card Click opens details
        card.addEventListener('click', (e) => {
          // If clicked the edit button, prevent opening card details
          if (e.target.closest('.col-btn-edit')) {
            e.stopPropagation();
            const colId = e.target.closest('.col-btn-edit').dataset.id;
            openEditModal(col);
            return;
          }
          // If clicked the delete button, prevent opening card
          if (e.target.closest('.col-btn-delete')) {
            e.stopPropagation();
            const colId = e.target.closest('.col-btn-delete').dataset.id;
            deleteCollection(colId, col.displayName);
            return;
          }
          openCollectionDetails(col);
        });

        collectionsList.appendChild(card);
      });

      lucide.createIcons();
    } catch (err) {
      collectionsList.innerHTML = `<div class="form-error">Failed to connect to API endpoint to load collections.</div>`;
    }
  }

  // Create Collection logic
  openCreateModalBtn.addEventListener('click', () => {
    createCollectionModal.classList.remove('hidden');
    createColError.classList.add('hidden');
  });

  const closeModal = () => {
    createCollectionModal.classList.add('hidden');
    createCollectionForm.reset();
  };

  closeCreateModalBtn.addEventListener('click', closeModal);
  cancelCreateModalBtn.addEventListener('click', closeModal);

  createCollectionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    createColError.classList.add('hidden');

    const displayName = document.getElementById('new-col-display-name').value.trim();
    const name = document.getElementById('new-col-name').value.trim().toLowerCase();
    const description = document.getElementById('new-col-description').value.trim();
    const isPrivate = Boolean(document.getElementById('new-col-private')?.checked);

    try {
      const response = await fetch('/api/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, displayName, description, isPrivate })
      });

      const result = await response.json();

      if (response.ok) {
        closeModal();
        loadCollections();
      } else {
        createColError.innerText = result.error || "Failed to create collection.";
        createColError.classList.remove('hidden');
      }
    } catch (err) {
      createColError.innerText = "Network connection failed.";
      createColError.classList.remove('hidden');
    }
  });

  async function deleteCollection(id, displayName) {
    if (!confirm(`Are you absolutely sure you want to delete the collection "${displayName}"?\nThis will permanently delete all associated documents and vector chunks.`)) {
      return;
    }

    try {
      const response = await fetch(`/api/collections/${id}`, { method: 'DELETE' });
      if (response.ok) {
        loadCollections();
      } else {
        alert("Failed to delete collection.");
      }
    } catch (err) {
      alert("Network error occurred.");
    }
  }

  // Edit Collection logic
  const openEditModal = (col) => {
    editColId.value = col.id;
    editColDisplayName.value = col.displayName;
    editColName.value = col.name;
    editColDescription.value = col.description || '';
    if (editColPrivate) editColPrivate.checked = Boolean(col.isPrivate);
    editCollectionModal.classList.remove('hidden');
    editColError.classList.add('hidden');
  };

  const closeEditModal = () => {
    editCollectionModal.classList.add('hidden');
    editCollectionForm.reset();
  };

  closeEditModalBtn.addEventListener('click', closeEditModal);
  cancelEditModalBtn.addEventListener('click', closeEditModal);

  editCollectionDetailsBtn.addEventListener('click', () => {
    if (activeCollection) {
      openEditModal(activeCollection);
    }
  });

  editCollectionForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    editColError.classList.add('hidden');

    const id = editColId.value;
    const displayName = editColDisplayName.value.trim();
    const name = editColName.value.trim().toLowerCase();
    const description = editColDescription.value.trim();
    const isPrivate = Boolean(editColPrivate?.checked);

    try {
      const response = await fetch(`/api/collections/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, displayName, description, isPrivate })
      });

      const result = await response.json();

      if (response.ok) {
        closeEditModal();
        
        // If we are currently looking at this collection's details, update the UI
        if (activeCollection && activeCollection.id === id) {
          activeCollection = result;
          detailDisplayName.innerText = result.displayName;
          detailSlug.innerText = result.name;
          if (detailPrivateBadge) detailPrivateBadge.classList.toggle('hidden', !result.isPrivate);
          detailDescription.innerText = result.description || 'No description provided.';
        }
        
        loadCollections();
      } else {
        editColError.innerText = result.error || "Failed to update collection.";
        editColError.classList.remove('hidden');
      }
    } catch (err) {
      editColError.innerText = "Network connection failed.";
      editColError.classList.remove('hidden');
    }
  });

  /* ==========================================
     Collection Details & Document Explorer
     ========================================== */
  function openCollectionDetails(col) {
    activeCollection = col;
    
    // Switch views
    collectionsList.classList.add('hidden');
    collectionsDetailView.classList.remove('hidden');

    // Populate Details info
    detailDisplayName.innerText = col.displayName;
    detailSlug.innerText = col.name;
    if (detailPrivateBadge) detailPrivateBadge.classList.toggle('hidden', !col.isPrivate);
    detailDescription.innerText = col.description || 'No description provided.';

    // Default to Documents Tab
    detailTabBtns[0].click();
  }

  backToCollectionsBtn.addEventListener('click', () => {
    activeCollection = null;
    loadCollections();
  });

  async function loadDocuments(collectionId) {
    if (window.docLoadTimeout) {
      clearTimeout(window.docLoadTimeout);
      window.docLoadTimeout = null;
    }

    // If table is completely empty (no rows at all, or has a loading spinner), show loading spinner first
    const isInitialLoad = !documentsTableBody.querySelector('tr[data-doc-id]');
    if (isInitialLoad) {
      documentsTableBody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align: center">
            <div class="loading-spinner">
              <i data-lucide="loader-2" class="spin"></i>
              <span>Loading documents...</span>
            </div>
          </td>
        </tr>
      `;
      lucide.createIcons();
      docsEmptyState.classList.add('hidden');
    }

    try {
      const response = await fetch(`/api/collections/${collectionId}/documents`);
      const documents = await response.json();

      if (documents.length === 0) {
        documentsTableBody.innerHTML = '';
        docsEmptyState.classList.remove('hidden');
        return;
      }

      docsEmptyState.classList.add('hidden');

      // Clear the loading spinner row if it's currently present
      const loadingRow = documentsTableBody.querySelector('tr td .loading-spinner');
      if (loadingRow) {
        documentsTableBody.innerHTML = '';
      }

      // 1. Remove rows for deleted documents
      const newDocIds = new Set(documents.map(d => d.id));
      const existingRows = Array.from(documentsTableBody.querySelectorAll('tr[data-doc-id]'));
      existingRows.forEach(row => {
        const rowDocId = row.getAttribute('data-doc-id');
        if (!newDocIds.has(rowDocId)) {
          row.remove();
        }
      });

      // 2. Add or update rows in place
      documents.forEach((doc, index) => {
        // Format size
        const sizeStr = doc.fileSizeBytes > 1024 * 1024 
          ? `${(doc.fileSizeBytes / 1024 / 1024).toFixed(1)} MB` 
          : `${(doc.fileSizeBytes / 1024).toFixed(1)} KB`;

        const dateStr = new Date(doc.createdAt).toLocaleString();

        let chunksDisplay = `${doc.chunkCount}`;
        if (doc.status === 'pending') {
          chunksDisplay = `<span class="status-badge status-pending" title="${doc.statusMessage || 'Pending initialization'}" style="background: rgba(255, 193, 7, 0.15); color: #d39e00; padding: 3px 6px; border-radius: 4px; font-size: 0.85em; font-weight: 600; display: inline-block;">Pending</span>`;
        } else if (doc.status === 'processing') {
          chunksDisplay = `<span class="status-badge status-processing" title="${doc.statusMessage || 'Vectorizing...'}" style="background: rgba(0, 123, 255, 0.15); color: #0056b3; padding: 3px 6px; border-radius: 4px; font-size: 0.85em; font-weight: 600; display: inline-block;">Indexing: ${doc.progressPercent}%</span>`;
        } else if (doc.status === 'failed') {
          chunksDisplay = `<span class="status-badge status-failed" title="${doc.statusMessage || 'Failed to index'}" style="background: rgba(220, 53, 69, 0.15); color: #bd2130; padding: 3px 6px; border-radius: 4px; font-size: 0.85em; font-weight: 600; display: inline-block;">Failed</span>`;
        }

        const isCompleted = doc.status === 'completed';
        const existingRow = documentsTableBody.querySelector(`tr[data-doc-id="${doc.id}"]`);

        if (existingRow) {
          // Title cell status tooltip
          const titleSpan = existingRow.querySelector('.doc-title-cell span');
          if (titleSpan && titleSpan.getAttribute('title') !== (doc.statusMessage || '')) {
            titleSpan.setAttribute('title', doc.statusMessage || '');
            titleSpan.innerText = doc.title; // Update in case parsed title was populated after upload
          }

          // Chunks Column (4th td, index 3)
          const chunksTd = existingRow.querySelectorAll('td')[3];
          if (chunksTd && chunksTd.innerHTML !== chunksDisplay) {
            chunksTd.innerHTML = chunksDisplay;
          }

          // Enable/disable Explore vector chunks button
          const viewBtn = existingRow.querySelector('.view-chunks');
          if (viewBtn) {
            const currentlyDisabled = viewBtn.hasAttribute('disabled');
            if (isCompleted && currentlyDisabled) {
              viewBtn.removeAttribute('disabled');
              viewBtn.removeAttribute('style');
              // Re-bind click handler since it was disabled
              viewBtn.addEventListener('click', () => {
                openChunksPreview(doc.id, doc.title);
              });
            } else if (!isCompleted && !currentlyDisabled) {
              viewBtn.setAttribute('disabled', 'true');
              viewBtn.setAttribute('style', 'opacity: 0.4; cursor: not-allowed;');
            }
          }
        } else {
          // Insert new row
          const tr = document.createElement('tr');
          tr.setAttribute('data-doc-id', doc.id);
          
          tr.innerHTML = `
            <td class="doc-title-cell">
              <i data-lucide="file"></i>
              <span title="${doc.statusMessage || ''}">${doc.title}</span>
            </td>
            <td>
              <span class="badge-type ${doc.fileType}">${doc.fileType.toUpperCase()}</span>
            </td>
            <td>${sizeStr}</td>
            <td>${chunksDisplay}</td>
            <td>${dateStr}</td>
            <td>
              <div class="doc-action-group">
                <button class="btn-table-action view-chunks" title="Explore vector chunks" data-id="${doc.id}" data-title="${doc.title}" ${!isCompleted ? 'disabled style="opacity: 0.4; cursor: not-allowed;"' : ''}>
                  <i data-lucide="eye"></i>
                </button>
                <button class="btn-table-action delete delete-doc" title="Delete document" data-id="${doc.id}" data-title="${doc.title}">
                  <i data-lucide="trash-2"></i>
                </button>
              </div>
            </td>
          `;

          // Click handlers
          if (isCompleted) {
            tr.querySelector('.view-chunks').addEventListener('click', () => {
              openChunksPreview(doc.id, doc.title);
            });
          }

          tr.querySelector('.delete-doc').addEventListener('click', () => {
            deleteDocument(doc.id, doc.title);
          });

          // Insert at correct index (stable ordering matching documents array)
          const referenceNode = documentsTableBody.children[index];
          if (referenceNode) {
            documentsTableBody.insertBefore(tr, referenceNode);
          } else {
            documentsTableBody.appendChild(tr);
          }
        }
      });

      lucide.createIcons();

      // Poll if any document is still pending or processing
      const hasActiveJobs = documents.some(doc => doc.status === 'pending' || doc.status === 'processing');
      if (hasActiveJobs) {
        window.docLoadTimeout = setTimeout(() => {
          if (activeCollection && activeCollection.id === collectionId) {
            loadDocuments(collectionId);
          }
        }, 2000);
      }
    } catch (err) {
      if (isInitialLoad) {
        documentsTableBody.innerHTML = `<tr><td colspan="6" style="color: var(--accent-red); text-align: center">Failed to connect to API to fetch documents.</td></tr>`;
      }
    }
  }

  async function deleteDocument(docId, title) {
    if (!confirm(`Are you sure you want to delete the document "${title}"?\nAll associated vector index segments will be removed.`)) {
      return;
    }

    try {
      const response = await fetch(`/api/documents/${docId}`, { method: 'DELETE' });
      if (response.ok) {
        loadDocuments(activeCollection.id);
      } else {
        alert("Failed to delete document.");
      }
    } catch (err) {
      alert("Network error.");
    }
  }

  /* ==========================================
     Drag and Drop File Upload
     ========================================== */
  // Drag & Drop event bindings
  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
    }, false);
  });

  dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length > 0) {
      handleSelectedFile(files[0]);
    }
  });

  fileInput.addEventListener('change', (e) => {
    if (fileInput.files.length > 0) {
      handleSelectedFile(fileInput.files[0]);
    }
  });

  function handleSelectedFile(file) {
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension !== 'md' && extension !== 'mdx' && extension !== 'pdf' && extension !== 'zip') {
      alert("Unsupported file type! Please upload a PDF, Markdown (.md, .mdx), or ZIP archive (.zip).");
      return;
    }

    selectedFile = file;
    
    // Update uploader card visual
    selectedFileName.innerText = file.name;
    selectedFileSize.innerText = `${(file.size / 1024).toFixed(1)} KB`;
    uploadTitleInput.value = file.name.replace(/\.[^/.]+$/, ""); // prefill title without extension

    // Toggle views
    dropZone.classList.add('hidden');
    uploadForm.classList.remove('hidden');
    ingestProgressBox.classList.add('hidden');
    startIngestBtn.disabled = false;
  }

  cancelUploadBtn.addEventListener('click', () => {
    selectedFile = null;
    uploadForm.classList.add('hidden');
    dropZone.classList.remove('hidden');
    fileInput.value = '';
  });

  /* ==========================================
     Ingest Ingestion & Upload Progress
     ========================================== */
  startIngestBtn.addEventListener('click', () => {
    if (!selectedFile || !activeCollection) return;

    // Initialize progress indicators
    startIngestBtn.disabled = true;
    ingestProgressBox.classList.remove('hidden');
    ingestProgressFill.style.width = '0%';
    ingestStatusText.innerText = "Initializing file transfer...";

    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('title', uploadTitleInput.value.trim());

    // Use XMLHttpRequest to track upload percentage
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/collections/${activeCollection.id}/upload`, true);

    const token = localStorage.getItem('docu_mcv_api_token') || localStorage.getItem('docu_mcp_api_token');
    if (token) {
      xhr.setRequestHeader('X-API-Token', token);
    }

    // Track upload progress
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        const percentComplete = Math.round((e.loaded / e.total) * 100);
        
        // Progress tracks raw upload (0-100%)
        ingestProgressFill.style.width = `${percentComplete}%`;
        ingestStatusText.innerText = `Uploading document contents... (${percentComplete}%)`;
 
        if (percentComplete === 100) {
          ingestStatusText.innerText = "Upload complete! Handing off to background indexer...";
        }
      }
    };

    xhr.onload = () => {
      if (xhr.status === 201 || xhr.status === 202) {
        ingestProgressFill.style.width = '100%';
        let successMsg = "File uploaded successfully! Indexing in background...";
        try {
          const resObj = JSON.parse(xhr.responseText);
          if (resObj.message) successMsg = resObj.message;
        } catch (e) {}
        ingestStatusText.innerText = successMsg;

        setTimeout(() => {
          alert(successMsg);
          cancelUploadBtn.click();
          detailTabBtns[0].click(); // Back to docs view
          if (activeCollection) {
            loadDocuments(activeCollection.id);
          }
        }, 1500);

      } else {
        let errMsg = "Failed to process document.";
        try {
          const errorData = JSON.parse(xhr.responseText || '{}');
          errMsg = errorData.error || errorData.message || errMsg;
        } catch (e) {}

        if (xhr.status === 401) {
          const newToken = prompt("Upload failed: Unauthorized (401). Please enter a valid API Token:");
          if (newToken) {
            localStorage.setItem('docu_mcp_api_token', newToken.trim());
            alert("Token updated. Please try your upload again.");
          }
        }
        handleIngestError(errMsg);
      }
    };

    xhr.onerror = () => {
      handleIngestError("Network transfer interrupted.");
    };

    xhr.send(formData);
  });

  function handleIngestError(msg) {
    alert(`Ingestion Error: ${msg}`);
    startIngestBtn.disabled = false;
    ingestProgressBox.classList.add('hidden');
  }

  /* ==========================================
     Explore Chunks Modal
     ========================================== */
  async function openChunksPreview(docId, title) {
    chunksModalTitle.innerText = `Chunks Explorer — ${title}`;
    chunksPreviewModal.classList.remove('hidden');
    chunksLoading.classList.remove('hidden');
    chunksList.classList.add('hidden');
    chunksList.innerHTML = '';

    try {
      const response = await fetch(`/api/documents/${docId}/chunks`);
      const data = await response.json();

      chunksLoading.classList.add('hidden');
      chunksList.classList.remove('hidden');

      if (data.chunks.length === 0) {
        chunksList.innerHTML = '<div class="empty-state">No chunks generated for this file.</div>';
        return;
      }

      data.chunks.forEach(chunk => {
        const item = document.createElement('div');
        item.className = 'chunk-row';

        const breadcrumbs = chunk.metadata?.headerPath?.length > 0 
          ? ` > ${chunk.metadata.headerPath.join(' > ')}` 
          : '';
        const pageText = chunk.metadata?.pageNumber ? `Page ${chunk.metadata.pageNumber}` : 'General';

        item.innerHTML = `
          <div class="chunk-row-header">
            <span>Index: #${chunk.chunkIndex}</span>
            <div class="chunk-row-meta">
              <span>${pageText}</span>
              <span>${breadcrumbs}</span>
            </div>
          </div>
          <p class="chunk-row-body">${chunk.content}</p>
          <div class="chunk-vector-box">
            <h5>Vector Embedding Snippet (all-MiniLM-L6-v2)</h5>
            <code>${chunk.embeddingSnippet}</code>
          </div>
        `;
        chunksList.appendChild(item);
      });
    } catch (err) {
      chunksLoading.classList.add('hidden');
      chunksList.classList.remove('hidden');
      chunksList.innerHTML = '<div class="form-error">Failed to connect to API to fetch vector chunks.</div>';
    }
  }

  closeChunksModalBtn.addEventListener('click', () => {
    chunksPreviewModal.classList.add('hidden');
  });

  /* ==========================================
     Semantic Search Playground
     ========================================== */
  async function populateSearchSelect() {
    searchCollectionSelect.innerHTML = '<option value="" disabled selected>Loading collections...</option>';
    searchResultsPanel.classList.add('hidden');
    
    try {
      const response = await fetch('/api/collections');
      const collections = await response.json();

      if (collections.length === 0) {
        searchCollectionSelect.innerHTML = '<option value="" disabled>No collections available. Create one first.</option>';
        return;
      }

      searchCollectionSelect.innerHTML = '';
      collections.forEach(col => {
        const option = document.createElement('option');
        option.value = col.id;
        option.innerText = `${col.displayName} (${col.name})`;
        searchCollectionSelect.appendChild(option);
      });
    } catch (err) {
      searchCollectionSelect.innerHTML = '<option value="" disabled>Error loading options</option>';
    }
  }

  searchPlaygroundForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const collectionId = searchCollectionSelect.value;
    const query = searchQueryInput.value.trim();
    const limit = parseInt(searchLimitInput.value);
    const minSimilarity = parseFloat(searchSimilarityInput.value);

    if (!collectionId || !query) return;

    searchResultsPanel.classList.remove('hidden');
    resultsList.innerHTML = `
      <div class="loading-spinner">
        <i data-lucide="loader-2" class="spin"></i>
        <span>Calculating embedding vector and running similarity matrix search in PostgreSQL...</span>
      </div>
    `;
    lucide.createIcons();

    try {
      const response = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collectionId, query, limit, minSimilarity })
      });

      const data = await response.json();

      if (data.resultsCount === 0) {
        resultsCount.innerText = "0 matches found";
        resultsList.innerHTML = `
          <div class="empty-state">
            <i data-lucide="frown"></i>
            <p>No document chunks matched your query "${query}" with similarity >= ${minSimilarity}.</p>
          </div>
        `;
        lucide.createIcons();
        return;
      }

      resultsCount.innerText = `${data.resultsCount} matches found`;
      resultsList.innerHTML = '';

      data.results.forEach(res => {
        const card = document.createElement('div');
        card.className = 'search-result-card';

        const pageText = res.metadata?.pageNumber ? `(Page ${res.metadata.pageNumber})` : '';
        const breadcrumbs = res.metadata?.headerPath?.length > 0 
          ? ` > ${res.metadata.headerPath.join(' > ')}` 
          : '';

        card.innerHTML = `
          <div class="res-card-header">
            <div class="res-source-details">
              <i data-lucide="file-text"></i>
              <span class="res-doc-title">${res.documentTitle} ${pageText}</span>
              <span class="res-breadcrumbs">${breadcrumbs}</span>
            </div>
            <span class="badge score-badge">Score: ${res.similarity.toFixed(4)}</span>
          </div>
          <p class="res-content">${res.content}</p>
        `;
        resultsList.appendChild(card);
      });

      lucide.createIcons();

    } catch (err) {
      resultsList.innerHTML = '<div class="form-error">Network request to search endpoint failed.</div>';
    }
  });

  /* ==========================================
     MCP Access Logs & Activity Chart
     ========================================== */
  const chartModeDaysBtn = document.getElementById('chart-mode-days');
  const chartModeHoursBtn = document.getElementById('chart-mode-hours');
  const chartDayControls = document.getElementById('chart-day-controls');
  const chartPrevDayBtn = document.getElementById('chart-prev-day');
  const chartNextDayBtn = document.getElementById('chart-next-day');
  const chartBack7dBtn = document.getElementById('chart-back-7d');
  const chartDateInput = document.getElementById('chart-date-input');
  const chartSubtitle = document.getElementById('mcp-chart-subtitle');
  const chartContainer = document.getElementById('mcp-chart-container');
  const chartTooltip = document.getElementById('mcp-chart-tooltip');

  const kpiTotal = document.getElementById('mcp-kpi-total');
  const kpiErrors = document.getElementById('mcp-kpi-errors');
  const kpiLatency = document.getElementById('mcp-kpi-latency');
  const kpiTopTool = document.getElementById('mcp-kpi-top-tool');
  const kpiRetention = document.getElementById('mcp-kpi-retention');

  const logsSearchInput = document.getElementById('logs-search-input');
  const logsToolFilter = document.getElementById('logs-tool-filter');
  const logsStatusFilter = document.getElementById('logs-status-filter');
  const logsDateChip = document.getElementById('logs-date-chip');
  const logsDateChipText = document.getElementById('logs-date-chip-text');
  const logsClearDateBtn = document.getElementById('logs-clear-date-btn');
  const logsRefreshBtn = document.getElementById('logs-refresh-btn');
  const logsTableBody = document.getElementById('mcp-logs-table-body');
  const logsEmptyState = document.getElementById('mcp-logs-empty');
  const logsPaginationInfo = document.getElementById('logs-pagination-info');
  const logsPrevPageBtn = document.getElementById('logs-prev-page');
  const logsNextPageBtn = document.getElementById('logs-next-page');

  const logDetailModal = document.getElementById('mcp-log-detail-modal');
  const closeLogDetailModalBtn = document.getElementById('close-mcp-log-modal-btn');
  const logDetailModalTitle = document.getElementById('mcp-log-modal-title');
  const logDetailMeta = document.getElementById('mcp-log-detail-meta');
  const logDetailClientSection = document.getElementById('mcp-log-detail-client-section');
  const logDetailClient = document.getElementById('mcp-log-detail-client');
  const logDetailParamsSection = document.getElementById('mcp-log-detail-params-section');
  const logDetailParams = document.getElementById('mcp-log-detail-params');
  const logDetailErrorSection = document.getElementById('mcp-log-detail-error-section');
  const logDetailError = document.getElementById('mcp-log-detail-error');

  function formatLocalYmd(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function shiftYmd(ymd, deltaDays) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(y, m - 1, d + deltaDays);
    return formatLocalYmd(dt);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const mcpLogsState = {
    chartMode: 'days', // 'days' | 'hours'
    viewMode: 'all',   // 'all' | 'clients'
    selectedDate: formatLocalYmd(new Date()),
    filterDate: null,  // YYYY-MM-DD or null
    filterHour: null,  // 0..23 or null
    limit: 50,
    offset: 0,
    total: 0,
    lastStats: null
  };

  const logsViewAllBtn = document.getElementById('logs-view-all');
  const logsViewClientsBtn = document.getElementById('logs-view-clients');
  const mcpLogsTableEl = document.getElementById('mcp-logs-table');
  const mcpClientsTableEl = document.getElementById('mcp-clients-table');
  const mcpClientsTableBody = document.getElementById('mcp-clients-table-body');
  const logsPageSizeSelect = document.getElementById('logs-page-size');

  const mcpGeoMapEl = document.getElementById('mcp-geo-map');
  const mcpMapSummary = document.getElementById('mcp-map-summary');
  const mcpTopRegionsList = document.getElementById('mcp-top-regions-list');
  let leafletMap = null;
  let leafletLayerGroup = null;

  if (chartDateInput) {
    chartDateInput.value = mcpLogsState.selectedDate;
    chartDateInput.max = formatLocalYmd(new Date());
  }

  function updateChartControlUI() {
    const isHours = mcpLogsState.chartMode === 'hours';
    chartModeDaysBtn.classList.toggle('active', !isHours);
    chartModeHoursBtn.classList.toggle('active', isHours);
    chartDayControls.classList.toggle('hidden', !isHours);

    if (logsViewAllBtn && logsViewClientsBtn) {
      const isClients = mcpLogsState.viewMode === 'clients';
      logsViewAllBtn.classList.toggle('active', !isClients);
      logsViewClientsBtn.classList.toggle('active', isClients);
      if (mcpLogsTableEl) mcpLogsTableEl.classList.toggle('hidden', isClients);
      if (mcpClientsTableEl) mcpClientsTableEl.classList.toggle('hidden', !isClients);
    }

    if (isHours) {
      chartDateInput.value = mcpLogsState.selectedDate;
      chartSubtitle.innerText = `Hourly breakdown for ${mcpLogsState.selectedDate} — click any hour bar to filter`;
    } else {
      chartSubtitle.innerText = 'Last 7 days — click any day bar to zoom into hourly view';
    }

    if (mcpLogsState.filterDate) {
      const hourSuffix =
        mcpLogsState.filterHour !== null
          ? ` · ${String(mcpLogsState.filterHour).padStart(2, '0')}:00–${String(mcpLogsState.filterHour).padStart(2, '0')}:59`
          : '';
      logsDateChipText.innerText = `${mcpLogsState.filterDate}${hourSuffix}`;
      logsDateChip.classList.remove('hidden');
    } else {
      logsDateChip.classList.add('hidden');
    }
  }

  async function loadMcpLogsView() {
    updateChartControlUI();
    await Promise.all([loadMcpChartStats(), loadMcpLogsTable(), loadMcpGeoMap()]);
  }

  async function loadMcpChartStats() {
    const tzOffset = new Date().getTimezoneOffset();
    const params = new URLSearchParams({
      mode: mcpLogsState.chartMode,
      days: '7',
      tzOffset: String(tzOffset)
    });
    if (mcpLogsState.chartMode === 'hours') {
      params.set('date', mcpLogsState.selectedDate);
    }

    try {
      const response = await fetch(`/api/mcp-logs/stats?${params.toString()}`);
      if (!response.ok) throw new Error('Failed to load stats');
      const data = await response.json();
      mcpLogsState.lastStats = data;

      kpiTotal.innerText = data.summary.totalCalls;
      kpiErrors.innerText = data.summary.errorCalls;
      kpiLatency.innerText = `${data.summary.avgDurationMs} ms`;
      kpiTopTool.innerText = data.summary.topTool || '—';
      kpiRetention.innerText = `${data.retentionDays} days`;

      renderMcpChart(data);
    } catch (err) {
      chartContainer.innerHTML = '<div class="form-error">Failed to load MCP activity chart.</div>';
    }
  }

  function renderMcpChart(data) {
    const buckets = data.buckets || [];
    const isDays = data.mode === 'days';
    const width = Math.max(chartContainer.clientWidth || 720, 320);
    const height = 195;
    const padLeft = 36;
    const padRight = 14;
    const padTop = 22;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxCount = Math.max(1, ...buckets.map(b => b.count));
    // Compute nice Y-axis max
    const yTicksCount = 3;
    const step = Math.max(1, Math.ceil(maxCount / yTicksCount));
    const yMax = step * yTicksCount;

    let gridSvg = '';
    for (let i = 0; i <= yTicksCount; i++) {
      const val = i * step;
      const y = padTop + plotH - (val / yMax) * plotH;
      gridSvg += `<line class="chart-grid-line" x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" />`;
      gridSvg += `<text class="chart-axis-label" x="${padLeft - 8}" y="${y + 4}" text-anchor="end">${val}</text>`;
    }

    const slotW = plotW / Math.max(1, buckets.length);
    const barW = isDays
      ? Math.min(54, Math.max(18, slotW * 0.48))
      : Math.min(22, Math.max(8, slotW * 0.64));

    let barsSvg = '';
    buckets.forEach((b, idx) => {
      const cx = padLeft + slotW * idx + slotW / 2;
      const barX = cx - barW / 2;
      const barH = b.count > 0 ? Math.max(3, (b.count / yMax) * plotH) : 0;
      const barY = padTop + plotH - barH;
      const errH = b.errorCount > 0 ? Math.max(2, (b.errorCount / yMax) * plotH) : 0;
      const errY = padTop + plotH - errH;

      const showXLabel = isDays || idx % 2 === 0 || idx === buckets.length - 1;
      const xLabel = isDays ? b.label : b.key;
      const isSelectedHour = !isDays && mcpLogsState.filterHour !== null && Number(b.key) === mcpLogsState.filterHour;

      barsSvg += `
        <g class="chart-bar-group clickable ${isSelectedHour ? 'selected' : ''}" data-index="${idx}">
          <rect class="chart-bar-hit" x="${padLeft + slotW * idx}" y="${padTop}" width="${slotW}" height="${plotH + padBottom}" />
          ${b.count > 0 ? `
            <rect class="chart-bar-rect" x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" fill="url(#mcpBarGrad)" />
          ` : `
            <rect x="${barX}" y="${padTop + plotH - 2}" width="${barW}" height="2" rx="1" fill="rgba(255,255,255,0.08)" />
          `}
          ${b.errorCount > 0 ? `
            <rect class="chart-bar-error" x="${barX}" y="${errY}" width="${barW}" height="${errH}" rx="2" />
          ` : ''}
          ${b.count > 0 && (isDays || b.count === maxCount) ? `
            <text class="chart-value-label" x="${cx}" y="${Math.max(12, barY - 6)}" text-anchor="middle">${b.count}</text>
          ` : ''}
          ${showXLabel ? `
            <text class="chart-axis-label" x="${cx}" y="${height - 8}" text-anchor="middle">${escapeHtml(xLabel)}</text>
          ` : ''}
        </g>
      `;
    });

    chartContainer.innerHTML = `
      <svg class="mcp-chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="MCP calls chart">
        <defs>
          <linearGradient id="mcpBarGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#8b5cf6" />
            <stop offset="100%" stop-color="#3b82f6" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${barsSvg}
      </svg>
    `;

    const groups = chartContainer.querySelectorAll('.chart-bar-group');
    groups.forEach((group) => {
      const idx = Number(group.getAttribute('data-index'));
      const bucket = buckets[idx];

      group.addEventListener('mouseenter', () => {
        const cx = padLeft + slotW * idx + slotW / 2;
        const barH = bucket.count > 0 ? Math.max(3, (bucket.count / yMax) * plotH) : 0;
        const barY = padTop + plotH - barH;
        const title = isDays ? bucket.key : `${data.date} ${bucket.label}`;
        const errLine = bucket.errorCount > 0
          ? ` · <span style="color: var(--accent-red)">${bucket.errorCount} errors</span>`
          : '';
        const hint = isDays
          ? '<div class="tt-hint">Click to zoom into hourly view</div>'
          : '<div class="tt-hint">Click to filter table &amp; map by this hour</div>';

        chartTooltip.innerHTML = `
          <div class="tt-title">${escapeHtml(title)}</div>
          <div>${bucket.count} MCP call${bucket.count === 1 ? '' : 's'}${errLine}</div>
          ${hint}
        `;
        chartTooltip.style.left = `${Math.max(70, Math.min(width - 70, cx))}px`;
        chartTooltip.style.top = `${Math.max(44, barY)}px`;
        chartTooltip.classList.remove('hidden');
      });

      group.addEventListener('mouseleave', () => {
        chartTooltip.classList.add('hidden');
      });

      if (isDays) {
        group.addEventListener('click', () => {
          mcpLogsState.chartMode = 'hours';
          mcpLogsState.selectedDate = bucket.key;
          mcpLogsState.filterDate = bucket.key;
          mcpLogsState.filterHour = null;
          mcpLogsState.offset = 0;
          chartTooltip.classList.add('hidden');
          loadMcpLogsView();
        });
      } else {
        group.addEventListener('click', () => {
          const clickedHour = Number(bucket.key);
          mcpLogsState.filterDate = mcpLogsState.selectedDate;
          mcpLogsState.filterHour = mcpLogsState.filterHour === clickedHour ? null : clickedHour;
          mcpLogsState.offset = 0;
          chartTooltip.classList.add('hidden');
          updateChartControlUI();
          renderMcpChart(data);
          loadMcpLogsTable();
          loadMcpGeoMap();
        });
      }
    });
  }

  function buildMcpFilterParams(includePagination = true) {
    const tzOffset = new Date().getTimezoneOffset();
    const params = new URLSearchParams({
      tzOffset: String(tzOffset)
    });

    if (includePagination) {
      params.set('limit', String(mcpLogsState.limit));
      params.set('offset', String(mcpLogsState.offset));
    }

    const search = logsSearchInput.value.trim();
    if (search) params.set('search', search);

    const toolVal = logsToolFilter.value;
    if (toolVal.startsWith('tool:')) {
      params.set('tool', toolVal.slice(5));
    } else if (toolVal.startsWith('method:')) {
      params.set('method', toolVal.slice(7));
    }

    const status = logsStatusFilter.value;
    if (status) params.set('status', status);

    if (mcpLogsState.filterDate) {
      params.set('date', mcpLogsState.filterDate);
      if (mcpLogsState.filterHour !== null) {
        params.set('hour', String(mcpLogsState.filterHour));
      }
    } else {
      params.set('days', '7');
    }

    return params;
  }

  async function loadMcpGeoMap() {
    if (!mcpGeoMapEl || typeof window.L === 'undefined') return;

    if (!leafletMap) {
      leafletMap = window.L.map(mcpGeoMapEl, {
        center: [28, 10],
        zoom: 2,
        minZoom: 1,
        maxZoom: 12,
        worldCopyJump: true,
      });
      window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 18,
      }).addTo(leafletMap);
      leafletLayerGroup = window.L.layerGroup().addTo(leafletMap);
    }

    setTimeout(() => leafletMap && leafletMap.invalidateSize(), 60);

    try {
      const params = buildMcpFilterParams(false);
      const res = await fetch(`/api/mcp-logs/geo?${params.toString()}`);
      if (!res.ok) throw new Error('Failed to load geo data');
      const data = await res.json();

      const points = data.points || [];
      const mapped = Number(data.totalMappedCalls || 0);
      const unmapped = Number(data.totalUnmappedCalls || 0);

      if (mcpMapSummary) {
        mcpMapSummary.innerText =
          unmapped > 0
            ? `${mapped} mapped call${mapped === 1 ? '' : 's'} across ${points.length} region${points.length === 1 ? '' : 's'} (${unmapped} local/unmapped)`
            : `${mapped} mapped call${mapped === 1 ? '' : 's'} across ${points.length} region${points.length === 1 ? '' : 's'}`;
      }

      leafletLayerGroup.clearLayers();

      if (points.length === 0) {
        if (mcpTopRegionsList) {
          mcpTopRegionsList.innerHTML = '<div style="font-size: 0.78rem; color: var(--text-muted); padding: 8px 2px;">No public IP locations in this time range.</div>';
        }
        return;
      }

      const maxCalls = Math.max(1, ...points.map((p) => p.callCount));
      const bounds = [];

      points.forEach((pt) => {
        const radius = 6 + Math.sqrt(pt.callCount / maxCalls) * 22;
        const marker = window.L.circleMarker([pt.latitude, pt.longitude], {
          radius,
          color: '#a78bfa',
          weight: 1.5,
          fillColor: '#8b5cf6',
          fillOpacity: 0.52,
        });
        const errLine = pt.errorCount > 0 ? `<br><span style="color:#f87171">${pt.errorCount} errors</span>` : '';
        marker.bindTooltip(
          `<strong>${escapeHtml(pt.label)}</strong><br>${pt.callCount} call${pt.callCount === 1 ? '' : 's'} · ${pt.uniqueIps} IP${pt.uniqueIps === 1 ? '' : 's'}${errLine}`,
          { direction: 'top', opacity: 0.95 }
        );
        marker.addTo(leafletLayerGroup);
        bounds.push([pt.latitude, pt.longitude]);
      });

      if (bounds.length === 1) {
        leafletMap.setView(bounds[0], 5);
      } else if (bounds.length > 1) {
        leafletMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 6 });
      }

      if (mcpTopRegionsList) {
        mcpTopRegionsList.innerHTML = '';
        points.slice(0, 12).forEach((pt) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'region-row-btn';
          btn.innerHTML = `
            <span class="region-row-label" title="${escapeHtml(pt.label)}">${escapeHtml(pt.label)}</span>
            <span class="region-row-count">${pt.callCount}</span>
          `;
          btn.addEventListener('click', () => {
            if (leafletMap) leafletMap.setView([pt.latitude, pt.longitude], 6);
          });
          mcpTopRegionsList.appendChild(btn);
        });
      }
    } catch {
      if (mcpMapSummary) mcpMapSummary.innerText = 'Failed to load map data';
    }
  }

  async function loadMcpLogsTable() {
    updateChartControlUI();
    const params = buildMcpFilterParams(true);

    if (mcpLogsState.viewMode === 'clients') {
      try {
        const response = await fetch(`/api/mcp-logs/clients?${params.toString()}`);
        if (!response.ok) throw new Error('Failed to load grouped clients');
        const data = await response.json();

        mcpLogsState.total = data.total;
        const clients = data.clients || [];

        if (clients.length === 0) {
          mcpClientsTableBody.innerHTML = '';
          logsEmptyState.classList.remove('hidden');
        } else {
          logsEmptyState.classList.add('hidden');
          mcpClientsTableBody.innerHTML = '';
          const maxCalls = Math.max(1, ...clients.map((c) => c.callCount));

          clients.forEach((c) => {
            const tr = document.createElement('tr');
            const nameLabel = c.clientName
              ? `${c.clientName}${c.clientVersion ? ` v${c.clientVersion}` : ''}`
              : (c.userAgent || 'Unknown Client');
            const locParts = [c.city, c.country].filter(Boolean).join(', ');
            const pct = Math.max(4, Math.round((c.callCount / maxCalls) * 100));

            tr.innerHTML = `
              <td>
                <span class="user-cell-primary" title="${escapeHtml(nameLabel)}">${escapeHtml(nameLabel)}</span>
                <span class="user-cell-sub">
                  <span class="log-transport-badge ${c.transport === 'stdio' ? 'stdio' : ''}">${escapeHtml(c.transport)}</span>
                  ${c.authUser ? ` · User: ${escapeHtml(c.authUser)}` : ''}
                </span>
              </td>
              <td>
                <span class="user-cell-primary" style="font-family: monospace; font-size: 0.82rem;">${escapeHtml(c.clientIp || '—')}</span>
                <span class="user-cell-sub">${escapeHtml([locParts, c.timezone].filter(Boolean).join(' · ') || '—')}</span>
              </td>
              <td>
                <div class="client-calls-cell">
                  <strong>${c.callCount}</strong>
                  <div class="client-calls-bar"><div class="client-calls-bar-fill" style="width:${pct}%"></div></div>
                </div>
              </td>
              <td>${c.errorCount > 0 ? `<span class="log-status-badge error">${c.errorCount}</span>` : '<span style="color: var(--text-muted);">0</span>'}</td>
              <td style="white-space: nowrap;">${c.avgDurationMs} ms</td>
              <td><span class="log-method-badge">${escapeHtml(c.topTool || '—')}</span></td>
              <td class="log-time-cell">${escapeHtml(new Date(c.lastSeen).toLocaleString())}</td>
            `;

            tr.title = 'Click to view individual calls from this client';
            tr.addEventListener('click', () => {
              const filterToken = c.clientIp || c.clientName || '';
              if (filterToken) logsSearchInput.value = filterToken;
              mcpLogsState.viewMode = 'all';
              mcpLogsState.offset = 0;
              loadMcpLogsTable();
              loadMcpGeoMap();
            });
            mcpClientsTableBody.appendChild(tr);
          });
        }

        const startIdx = data.total === 0 ? 0 : data.offset + 1;
        const endIdx = Math.min(data.offset + clients.length, data.total);
        logsPaginationInfo.innerText = `Showing ${startIdx}–${endIdx} of ${data.total} clients`;
        logsPrevPageBtn.disabled = data.offset <= 0;
        logsNextPageBtn.disabled = data.offset + clients.length >= data.total;
      } catch {
        mcpClientsTableBody.innerHTML = `<tr><td colspan="7" style="color: var(--accent-red); text-align: center;">Failed to load grouped clients.</td></tr>`;
      }
      return;
    }

    try {
      const response = await fetch(`/api/mcp-logs?${params.toString()}`);
      if (!response.ok) throw new Error('Failed to load logs');
      const data = await response.json();

      mcpLogsState.total = data.total;
      const logs = data.logs || [];

      if (logs.length === 0) {
        logsTableBody.innerHTML = '';
        logsEmptyState.classList.remove('hidden');
      } else {
        logsEmptyState.classList.add('hidden');
        logsTableBody.innerHTML = '';
        logs.forEach((entry) => {
          const tr = document.createElement('tr');
          const timeStr = new Date(entry.timestamp).toLocaleString();
          const paramsPreview = entry.errorMessage
            ? `⚠ ${entry.errorMessage}`
            : (entry.params || '—');

          const clientLabel = entry.clientName
            ? `${entry.clientName}${entry.clientVersion ? ` v${entry.clientVersion}` : ''}`
            : (entry.userAgent || '');
          const geoParts = [entry.clientIp, entry.clientTimezone || entry.clientMeta?.country].filter(Boolean);

          tr.innerHTML = `
            <td class="log-time-cell">${escapeHtml(timeStr)}</td>
            <td>
              <div class="log-method-cell">
                <span class="log-method-badge">${escapeHtml(entry.method)}</span>
                ${entry.toolName ? `<span class="log-tool-name">${escapeHtml(entry.toolName)}</span>` : ''}
              </div>
            </td>
            <td class="log-params-cell" title="${escapeHtml(paramsPreview)}">${escapeHtml(paramsPreview)}</td>
            <td>
              <span class="log-transport-badge ${entry.transport === 'stdio' ? 'stdio' : ''}">${escapeHtml(entry.transport)}</span>
              ${clientLabel ? `<span class="log-client-sub" title="${escapeHtml(clientLabel)}">${escapeHtml(clientLabel)}</span>` : ''}
              ${geoParts.length > 0 ? `<span class="log-ip-sub">${escapeHtml(geoParts.join(' · '))}</span>` : ''}
            </td>
            <td style="white-space: nowrap;">${entry.durationMs} ms</td>
            <td>
              <span class="log-status-badge ${entry.status === 'error' ? 'error' : 'ok'}">${escapeHtml(entry.status)}</span>
            </td>
          `;

          tr.addEventListener('click', () => openMcpLogDetailModal(entry));
          logsTableBody.appendChild(tr);
        });
      }

      const startIdx = data.total === 0 ? 0 : data.offset + 1;
      const endIdx = Math.min(data.offset + logs.length, data.total);
      logsPaginationInfo.innerText = `Showing ${startIdx}–${endIdx} of ${data.total} entries`;
      logsPrevPageBtn.disabled = data.offset <= 0;
      logsNextPageBtn.disabled = data.offset + logs.length >= data.total;
    } catch (err) {
      logsTableBody.innerHTML = `<tr><td colspan="6" style="color: var(--accent-red); text-align: center;">Failed to load MCP logs.</td></tr>`;
    }
  }

  function openMcpLogDetailModal(entry) {
    logDetailModalTitle.innerText = entry.toolName
      ? `${entry.method} — ${entry.toolName}`
      : entry.method;

    const meta = entry.clientMeta || {};
    const clientDisplay = entry.clientName
      ? `${entry.clientName}${entry.clientVersion ? ` (${entry.clientVersion})` : ''}`
      : '—';
    const locationDisplay = [meta.city, meta.region, meta.country].filter(Boolean).join(', ') || '—';

    logDetailMeta.innerHTML = `
      <div class="log-meta-item"><span>Timestamp</span><strong>${escapeHtml(new Date(entry.timestamp).toLocaleString())}</strong></div>
      <div class="log-meta-item"><span>Status</span><strong>${escapeHtml(entry.status.toUpperCase())}</strong></div>
      <div class="log-meta-item"><span>Duration</span><strong>${entry.durationMs} ms</strong></div>
      <div class="log-meta-item"><span>Transport</span><strong>${escapeHtml(entry.transport)}</strong></div>
      <div class="log-meta-item"><span>MCP Client</span><strong>${escapeHtml(clientDisplay)}</strong></div>
      <div class="log-meta-item"><span>Protocol</span><strong>${escapeHtml(meta.mcpProtocolVersion || '—')}</strong></div>
      <div class="log-meta-item"><span>Client IP</span><strong>${escapeHtml(entry.clientIp || '—')}</strong></div>
      <div class="log-meta-item"><span>Timezone</span><strong>${escapeHtml(entry.clientTimezone || meta.timezone || '—')}</strong></div>
      <div class="log-meta-item"><span>Location</span><strong>${escapeHtml(locationDisplay)}</strong></div>
      <div class="log-meta-item"><span>Language</span><strong>${escapeHtml(meta.acceptLanguage || '—')}</strong></div>
      <div class="log-meta-item"><span>User-Agent</span><strong>${escapeHtml(entry.userAgent || meta.userAgent || '—')}</strong></div>
      <div class="log-meta-item"><span>Session ID</span><strong>${escapeHtml(entry.sessionId || '—')}</strong></div>
    `;

    if (logDetailClientSection && logDetailClient) {
      if (meta && Object.keys(meta).length > 0) {
        logDetailClient.textContent = JSON.stringify(meta, null, 2);
        logDetailClientSection.classList.remove('hidden');
      } else {
        logDetailClientSection.classList.add('hidden');
      }
    }

    if (entry.params) {
      let formatted = entry.params;
      try {
        formatted = JSON.stringify(JSON.parse(entry.params), null, 2);
      } catch {}
      logDetailParams.textContent = formatted;
      logDetailParamsSection.classList.remove('hidden');
    } else {
      logDetailParams.textContent = '(no parameters)';
      logDetailParamsSection.classList.remove('hidden');
    }

    if (entry.errorMessage) {
      logDetailError.textContent = entry.errorMessage;
      logDetailErrorSection.classList.remove('hidden');
    } else {
      logDetailErrorSection.classList.add('hidden');
    }

    logDetailModal.classList.remove('hidden');
  }

  closeLogDetailModalBtn.addEventListener('click', () => {
    logDetailModal.classList.add('hidden');
  });

  logDetailModal.addEventListener('click', (e) => {
    if (e.target === logDetailModal) {
      logDetailModal.classList.add('hidden');
    }
  });

  // Chart mode & date controls
  chartModeDaysBtn.addEventListener('click', () => {
    mcpLogsState.chartMode = 'days';
    mcpLogsState.filterDate = null;
    mcpLogsState.filterHour = null;
    mcpLogsState.offset = 0;
    loadMcpLogsView();
  });

  chartModeHoursBtn.addEventListener('click', () => {
    mcpLogsState.chartMode = 'hours';
    mcpLogsState.filterDate = mcpLogsState.selectedDate;
    mcpLogsState.filterHour = null;
    mcpLogsState.offset = 0;
    loadMcpLogsView();
  });

  chartBack7dBtn.addEventListener('click', () => {
    mcpLogsState.chartMode = 'days';
    mcpLogsState.filterDate = null;
    mcpLogsState.filterHour = null;
    mcpLogsState.offset = 0;
    loadMcpLogsView();
  });

  chartDateInput.addEventListener('change', () => {
    if (!chartDateInput.value) return;
    mcpLogsState.selectedDate = chartDateInput.value;
    mcpLogsState.filterDate = chartDateInput.value;
    mcpLogsState.filterHour = null;
    mcpLogsState.offset = 0;
    loadMcpLogsView();
  });

  chartPrevDayBtn.addEventListener('click', () => {
    mcpLogsState.selectedDate = shiftYmd(mcpLogsState.selectedDate, -1);
    mcpLogsState.filterDate = mcpLogsState.selectedDate;
    mcpLogsState.filterHour = null;
    mcpLogsState.offset = 0;
    loadMcpLogsView();
  });

  chartNextDayBtn.addEventListener('click', () => {
    const today = formatLocalYmd(new Date());
    const next = shiftYmd(mcpLogsState.selectedDate, 1);
    if (next <= today) {
      mcpLogsState.selectedDate = next;
      mcpLogsState.filterDate = next;
      mcpLogsState.filterHour = null;
      mcpLogsState.offset = 0;
      loadMcpLogsView();
    }
  });

  if (logsViewAllBtn) {
    logsViewAllBtn.addEventListener('click', () => {
      mcpLogsState.viewMode = 'all';
      mcpLogsState.offset = 0;
      loadMcpLogsTable();
    });
  }

  if (logsViewClientsBtn) {
    logsViewClientsBtn.addEventListener('click', () => {
      mcpLogsState.viewMode = 'clients';
      mcpLogsState.offset = 0;
      loadMcpLogsTable();
    });
  }

  if (logsPageSizeSelect) {
    logsPageSizeSelect.addEventListener('change', () => {
      const val = parseInt(logsPageSizeSelect.value, 10);
      mcpLogsState.limit = Number.isNaN(val) ? 50 : val;
      mcpLogsState.offset = 0;
      loadMcpLogsTable();
    });
  }

  // Table filter controls
  let logsSearchTimer = null;
  logsSearchInput.addEventListener('input', () => {
    clearTimeout(logsSearchTimer);
    logsSearchTimer = setTimeout(() => {
      mcpLogsState.offset = 0;
      loadMcpLogsTable();
      loadMcpGeoMap();
    }, 250);
  });

  logsToolFilter.addEventListener('change', () => {
    mcpLogsState.offset = 0;
    loadMcpLogsTable();
    loadMcpGeoMap();
  });

  logsStatusFilter.addEventListener('change', () => {
    mcpLogsState.offset = 0;
    loadMcpLogsTable();
    loadMcpGeoMap();
  });

  logsClearDateBtn.addEventListener('click', () => {
    if (mcpLogsState.filterHour !== null) {
      mcpLogsState.filterHour = null;
    } else {
      mcpLogsState.filterDate = null;
    }
    mcpLogsState.offset = 0;
    updateChartControlUI();
    if (mcpLogsState.lastStats) renderMcpChart(mcpLogsState.lastStats);
    loadMcpLogsTable();
    loadMcpGeoMap();
  });

  logsRefreshBtn.addEventListener('click', () => {
    loadMcpLogsView();
  });

  logsPrevPageBtn.addEventListener('click', () => {
    mcpLogsState.offset = Math.max(0, mcpLogsState.offset - mcpLogsState.limit);
    loadMcpLogsTable();
  });

  logsNextPageBtn.addEventListener('click', () => {
    if (mcpLogsState.offset + mcpLogsState.limit < mcpLogsState.total) {
      mcpLogsState.offset += mcpLogsState.limit;
      loadMcpLogsTable();
    }
  });

  // Re-render SVG chart responsively on window resize
  let chartResizeTimer = null;
  window.addEventListener('resize', () => {
    if (!mcpLogsState.lastStats) return;
    const mcpLogsTab = document.getElementById('tab-mcp-logs');
    if (!mcpLogsTab || !mcpLogsTab.classList.contains('active')) return;
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
      renderMcpChart(mcpLogsState.lastStats);
    }, 120);
  });

  /* ==========================================
     Users Management (Admin Only)
     ========================================== */
  const usersKpiTotal = document.getElementById('users-kpi-total');
  const usersKpiActive = document.getElementById('users-kpi-active');
  const usersKpiAdmins = document.getElementById('users-kpi-admins');
  const usersSearchInput = document.getElementById('users-search-input');
  const usersRoleFilter = document.getElementById('users-role-filter');
  const usersStatusFilter = document.getElementById('users-status-filter');
  const usersRefreshBtn = document.getElementById('users-refresh-btn');
  const usersTableBody = document.getElementById('users-table-body');
  const usersEmptyState = document.getElementById('users-empty-state');

  const userColsModal = document.getElementById('user-collections-modal');
  const closeUserColsModalBtn = document.getElementById('close-user-cols-modal-btn');
  const userColsModalTitle = document.getElementById('user-cols-modal-title');
  const userColsModalMeta = document.getElementById('user-cols-modal-meta');
  const userColsModalList = document.getElementById('user-cols-modal-list');

  const resetPwModal = document.getElementById('reset-user-password-modal');
  const closeResetPwModalBtn = document.getElementById('close-reset-pw-modal-btn');
  const cancelResetPwBtn = document.getElementById('cancel-reset-pw-btn');
  const resetPwModalTitle = document.getElementById('reset-pw-modal-title');
  const resetPwForm = document.getElementById('reset-user-password-form');
  const resetPwUserId = document.getElementById('reset-pw-user-id');
  const resetPwNewPassword = document.getElementById('reset-pw-new-password');
  const resetPwError = document.getElementById('reset-pw-error');
  const resetPwSuccess = document.getElementById('reset-pw-success');

  let cachedUsers = [];

  async function loadUsersView() {
    if (!usersTableBody) return;
    usersTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center; color: var(--text-muted);">Loading users...</td></tr>';
    try {
      const res = await fetch('/api/users');
      if (!res.ok) throw new Error('Failed to load users');
      const data = await res.json();
      cachedUsers = data.users || [];

      if (usersKpiTotal) usersKpiTotal.innerText = data.summary?.totalUsers ?? cachedUsers.length;
      if (usersKpiActive) usersKpiActive.innerText = data.summary?.activeUsers ?? 0;
      if (usersKpiAdmins) usersKpiAdmins.innerText = data.summary?.adminUsers ?? 0;

      renderUsersTable();
    } catch (err) {
      usersTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center; color: var(--accent-red);">Failed to load users.</td></tr>';
    }
  }

  function renderUsersTable() {
    const q = (usersSearchInput?.value || '').trim().toLowerCase();
    const roleVal = usersRoleFilter?.value || '';
    const statusVal = usersStatusFilter?.value || '';

    const filtered = cachedUsers.filter((u) => {
      if (roleVal && u.role !== roleVal) return false;
      if (statusVal === 'active' && !u.isActive) return false;
      if (statusVal === 'disabled' && u.isActive) return false;
      if (q) {
        const matchUser =
          u.username.toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q);
        const matchCol = (u.collections || []).some(
          (c) => c.displayName.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
        );
        if (!matchUser && !matchCol) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      usersTableBody.innerHTML = '';
      usersEmptyState.classList.remove('hidden');
      lucide.createIcons();
      return;
    }

    usersEmptyState.classList.add('hidden');
    usersTableBody.innerHTML = '';

    filtered.forEach((u) => {
      const isSelf = Boolean(currentAdminUser && currentAdminUser.id === u.id);
      const lastLoginText = u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never';
      const joinedText = u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—';
      const privNote = u.privateCollectionCount > 0 ? ` (${u.privateCollectionCount} private)` : '';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>
          <span class="user-cell-primary">${escapeHtml(u.username)}${isSelf ? ' <span style="color: var(--primary); font-size: 0.72rem;">(you)</span>' : ''}</span>
          <span class="user-cell-sub">${escapeHtml(u.email || 'No email')} · Joined ${escapeHtml(joinedText)}</span>
        </td>
        <td>
          <span class="${u.role === 'admin' ? 'role-badge-admin' : 'role-badge-user'}">${escapeHtml(u.role)}</span>
        </td>
        <td>
          <span class="log-status-badge ${u.isActive ? 'ok' : 'error'}">${u.isActive ? 'Active' : 'Disabled'}</span>
        </td>
        <td>
          <button type="button" class="user-cols-trigger" data-action="view-cols">
            <i data-lucide="folder-open" style="width: 14px; height: 14px; color: var(--primary);"></i>
            <span>${u.collectionCount} collection${u.collectionCount === 1 ? '' : 's'}${escapeHtml(privNote)} · ${u.documentCount} doc${u.documentCount === 1 ? '' : 's'}</span>
          </button>
        </td>
        <td style="white-space: nowrap; font-size: 0.82rem; color: var(--text-muted);">${escapeHtml(lastLoginText)}</td>
        <td>
          <div class="user-actions-row">
            <button type="button" class="btn btn-sm btn-secondary btn-icon" data-action="toggle-active" title="${u.isActive ? 'Disable user' : 'Enable user'}" ${isSelf ? 'disabled' : ''}>
              <i data-lucide="${u.isActive ? 'user-x' : 'user-check'}"></i>
            </button>
            <button type="button" class="btn btn-sm btn-secondary btn-icon" data-action="toggle-role" title="${u.role === 'admin' ? 'Demote to user' : 'Promote to admin'}" ${isSelf ? 'disabled' : ''}>
              <i data-lucide="shield"></i>
            </button>
            <button type="button" class="btn btn-sm btn-secondary btn-icon" data-action="reset-pw" title="Reset password">
              <i data-lucide="key-round"></i>
            </button>
            <button type="button" class="btn btn-sm btn-secondary btn-icon" data-action="rotate-token" title="Regenerate user's MCP token">
              <i data-lucide="refresh-cw"></i>
            </button>
            <button type="button" class="btn btn-sm btn-secondary btn-icon" data-action="delete" title="Delete user" style="color: var(--accent-red);" ${isSelf ? 'disabled' : ''}>
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        </td>
      `;

      tr.querySelector('[data-action="view-cols"]').addEventListener('click', () => openUserCollectionsModal(u));

      const toggleActiveBtn = tr.querySelector('[data-action="toggle-active"]');
      if (toggleActiveBtn && !isSelf) {
        toggleActiveBtn.addEventListener('click', async () => {
          const actionLabel = u.isActive ? 'disable' : 'enable';
          if (!confirm(`Are you sure you want to ${actionLabel} user "${u.username}"?`)) return;
          const res = await fetch(`/api/users/${u.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isActive: !u.isActive }),
          });
          const data = await res.json();
          if (!res.ok) alert(data.error || 'Failed to update user.');
          else loadUsersView();
        });
      }

      const toggleRoleBtn = tr.querySelector('[data-action="toggle-role"]');
      if (toggleRoleBtn && !isSelf) {
        toggleRoleBtn.addEventListener('click', async () => {
          const nextRole = u.role === 'admin' ? 'user' : 'admin';
          if (!confirm(`Change role of "${u.username}" to "${nextRole}"?`)) return;
          const res = await fetch(`/api/users/${u.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: nextRole }),
          });
          const data = await res.json();
          if (!res.ok) alert(data.error || 'Failed to update user role.');
          else loadUsersView();
        });
      }

      tr.querySelector('[data-action="reset-pw"]').addEventListener('click', () => {
        resetPwUserId.value = u.id;
        resetPwModalTitle.innerText = `Reset Password — ${u.username}`;
        resetPwForm.reset();
        resetPwError.classList.add('hidden');
        resetPwSuccess.classList.add('hidden');
        resetPwModal.classList.remove('hidden');
        setTimeout(() => resetPwNewPassword.focus(), 50);
      });

      tr.querySelector('[data-action="rotate-token"]').addEventListener('click', async () => {
        if (!confirm(`Regenerate MCP access token for "${u.username}"?\nTheir old token will stop working immediately.`)) return;
        const res = await fetch(`/api/users/${u.id}/regenerate-token`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) alert(data.error || 'Failed to regenerate token.');
        else {
          alert(`New MCP access token generated for "${u.username}".`);
          loadUsersView();
        }
      });

      const deleteBtn = tr.querySelector('[data-action="delete"]');
      if (deleteBtn && !isSelf) {
        deleteBtn.addEventListener('click', async () => {
          if (!confirm(`Delete user "${u.username}"?`)) return;
          let deleteCols = false;
          if (u.collectionCount > 0) {
            deleteCols = confirm(
              `User "${u.username}" owns ${u.collectionCount} collection(s).\n\nClick OK to ALSO DELETE their collections and documents.\nClick Cancel to keep their collections (reassigned to your admin account).`
            );
          }
          const res = await fetch(`/api/users/${u.id}?deleteCollections=${deleteCols ? 'true' : 'false'}`, {
            method: 'DELETE',
          });
          const data = await res.json();
          if (!res.ok) alert(data.error || 'Failed to delete user.');
          else loadUsersView();
        });
      }

      usersTableBody.appendChild(tr);
    });

    lucide.createIcons();
  }

  function openUserCollectionsModal(user) {
    userColsModalTitle.innerText = `Collections Uploaded by ${user.username}`;
    userColsModalMeta.innerHTML = `
      <div class="log-meta-item"><span>Username</span><strong>${escapeHtml(user.username)}</strong></div>
      <div class="log-meta-item"><span>Email</span><strong>${escapeHtml(user.email || '—')}</strong></div>
      <div class="log-meta-item"><span>Role</span><strong>${escapeHtml(user.role.toUpperCase())}</strong></div>
      <div class="log-meta-item"><span>Status</span><strong>${user.isActive ? 'ACTIVE' : 'DISABLED'}</strong></div>
      <div class="log-meta-item"><span>Collections</span><strong>${user.collectionCount} (${user.privateCollectionCount} private)</strong></div>
      <div class="log-meta-item"><span>Documents</span><strong>${user.documentCount}</strong></div>
    `;

    const cols = user.collections || [];
    if (cols.length === 0) {
      userColsModalList.innerHTML = '<div class="empty-state" style="padding: 28px;"><p>This user has not uploaded any collections yet.</p></div>';
    } else {
      userColsModalList.innerHTML = '';
      cols.forEach((col) => {
        const sizeKB = ((col.totalStorageBytes || 0) / 1024).toFixed(1);
        const sizeStr = Number(sizeKB) > 1024 ? `${(Number(sizeKB) / 1024).toFixed(2)} MB` : `${sizeKB} KB`;

        const item = document.createElement('div');
        item.className = 'user-col-item';
        item.innerHTML = `
          <div class="user-col-item-info">
            <div class="user-col-item-title">
              <strong>${escapeHtml(col.displayName)}</strong>
              <span class="col-card-slug">${escapeHtml(col.name)}</span>
              ${col.isPrivate ? '<span class="badge-private"><i data-lucide="lock" style="width: 11px; height: 11px;"></i> Private</span>' : '<span class="log-status-badge ok">Public</span>'}
            </div>
            <div class="user-col-item-meta">
              ${col.documentCount} doc${col.documentCount === 1 ? '' : 's'} · ${col.chunkCount} chunks · ${sizeStr} · Created ${escapeHtml(new Date(col.createdAt).toLocaleDateString())}
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-secondary open-col-btn">
            <i data-lucide="external-link"></i>
            <span>Inspect</span>
          </button>
        `;
        item.querySelector('.open-col-btn').addEventListener('click', () => {
          userColsModal.classList.add('hidden');
          const colsNavBtn = document.querySelector('.nav-btn[data-tab="collections"]');
          if (colsNavBtn) colsNavBtn.click();
          openCollectionDetails(col);
        });
        userColsModalList.appendChild(item);
      });
    }

    userColsModal.classList.remove('hidden');
    lucide.createIcons();
  }

  if (closeUserColsModalBtn) {
    closeUserColsModalBtn.addEventListener('click', () => userColsModal.classList.add('hidden'));
  }
  if (userColsModal) {
    userColsModal.addEventListener('click', (e) => {
      if (e.target === userColsModal) userColsModal.classList.add('hidden');
    });
  }

  function closeResetPwModal() {
    resetPwModal.classList.add('hidden');
    resetPwForm.reset();
    resetPwError.classList.add('hidden');
    resetPwSuccess.classList.add('hidden');
  }
  if (closeResetPwModalBtn) closeResetPwModalBtn.addEventListener('click', closeResetPwModal);
  if (cancelResetPwBtn) cancelResetPwBtn.addEventListener('click', closeResetPwModal);
  if (resetPwModal) {
    resetPwModal.addEventListener('click', (e) => {
      if (e.target === resetPwModal) closeResetPwModal();
    });
  }

  if (resetPwForm) {
    resetPwForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      resetPwError.classList.add('hidden');
      resetPwSuccess.classList.add('hidden');
      const uid = resetPwUserId.value;
      const newPassword = resetPwNewPassword.value;

      try {
        const res = await fetch(`/api/users/${uid}/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword }),
        });
        const data = await res.json();
        if (!res.ok) {
          resetPwError.innerText = data.error || 'Failed to reset password.';
          resetPwError.classList.remove('hidden');
        } else {
          resetPwSuccess.innerText = data.message || 'Password reset successfully.';
          resetPwSuccess.classList.remove('hidden');
          resetPwForm.reset();
          setTimeout(closeResetPwModal, 1200);
        }
      } catch {
        resetPwError.innerText = 'Network error while resetting password.';
        resetPwError.classList.remove('hidden');
      }
    });
  }

  if (usersSearchInput) usersSearchInput.addEventListener('input', renderUsersTable);
  if (usersRoleFilter) usersRoleFilter.addEventListener('change', renderUsersTable);
  if (usersStatusFilter) usersStatusFilter.addEventListener('change', renderUsersTable);
  if (usersRefreshBtn) usersRefreshBtn.addEventListener('click', loadUsersView);

});
