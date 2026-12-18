document.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons();

  const mcpUrl = `${window.location.origin}/api/mcp`;

  const loadingEl = document.getElementById('account-loading');
  const authView = document.getElementById('account-auth-view');
  const portalView = document.getElementById('account-portal-view');
  const navAdminLink = document.getElementById('nav-admin-link');
  const navLogoutBtn = document.getElementById('nav-logout-btn');

  // Auth mode tabs
  const authModeTabs = document.querySelectorAll('.auth-mode-tab');
  const loginForm = document.getElementById('user-login-form');
  const loginUsername = document.getElementById('user-login-username');
  const loginPassword = document.getElementById('user-login-password');
  const loginError = document.getElementById('user-login-error');
  const loginSubmit = document.getElementById('user-login-submit');

  const registerForm = document.getElementById('user-register-form');
  const regUsername = document.getElementById('reg-username');
  const regEmail = document.getElementById('reg-email');
  const regPassword = document.getElementById('reg-password');
  const regPasswordConfirm = document.getElementById('reg-password-confirm');
  const registerError = document.getElementById('user-register-error');
  const registerSubmit = document.getElementById('user-register-submit');

  // Portal elements
  const portalUsername = document.getElementById('portal-username');
  const portalRoleBadge = document.getElementById('portal-role-badge');
  const portalEmail = document.getElementById('portal-email');

  const mcpTokenInput = document.getElementById('mcp-token-input');
  const toggleTokenVisBtn = document.getElementById('toggle-token-vis-btn');
  const copyTokenBtn = document.getElementById('copy-token-btn');
  const regenerateTokenBtn = document.getElementById('regenerate-token-btn');
  const tokenCreatedAt = document.getElementById('token-created-at');
  const tokenStatusMsg = document.getElementById('token-status-msg');

  const setupTabs = document.querySelectorAll('.setup-tab');
  const setupDesc = document.getElementById('portal-setup-desc');
  const setupCode = document.getElementById('portal-setup-code');
  const copySnippetBtn = document.getElementById('portal-copy-snippet-btn');
  const collectionsGrid = document.getElementById('portal-collections-grid');

  // My Collections CRUD & Document Upload elements
  const newCollectionBtn = document.getElementById('portal-new-collection-btn');
  const colFormCard = document.getElementById('portal-col-form-card');
  const colFormTitle = document.getElementById('portal-col-form-title');
  const colForm = document.getElementById('portal-col-form');
  const colEditId = document.getElementById('portal-col-edit-id');
  const colDisplayName = document.getElementById('portal-col-display-name');
  const colSlug = document.getElementById('portal-col-slug');
  const colDesc = document.getElementById('portal-col-desc');
  const colPrivate = document.getElementById('portal-col-private');
  const colFormError = document.getElementById('portal-col-form-error');
  const colFormSubmit = document.getElementById('portal-col-form-submit');
  const colFormCancel = document.getElementById('portal-col-form-cancel');

  const colDocsPanel = document.getElementById('portal-col-docs-panel');
  const docsColTitle = document.getElementById('portal-docs-col-title');
  const docsColSlug = document.getElementById('portal-docs-col-slug');
  const docsColPrivate = document.getElementById('portal-docs-col-private');
  const docsColPublic = document.getElementById('portal-docs-col-public');
  const docsColDesc = document.getElementById('portal-docs-col-desc');
  const docsBackBtn = document.getElementById('portal-docs-back-btn');
  const uploadForm = document.getElementById('portal-upload-form');
  const uploadFile = document.getElementById('portal-upload-file');
  const uploadTitle = document.getElementById('portal-upload-title');
  const uploadSubmit = document.getElementById('portal-upload-submit');
  const uploadError = document.getElementById('portal-upload-error');
  const uploadSuccess = document.getElementById('portal-upload-success');
  const docsTbody = document.getElementById('portal-docs-tbody');
  const docsEmpty = document.getElementById('portal-docs-empty');

  let activeCol = null;
  let docsPollTimer = null;

  // Change password panel
  const togglePwPanelBtn = document.getElementById('toggle-pw-panel-btn');
  const changePwPanel = document.getElementById('change-pw-panel');
  const cancelPwPanelBtn = document.getElementById('cancel-pw-panel-btn');
  const changePwForm = document.getElementById('portal-change-pw-form');
  const cpCurrent = document.getElementById('portal-cp-current');
  const cpNew = document.getElementById('portal-cp-new');
  const cpConfirm = document.getElementById('portal-cp-confirm');
  const cpError = document.getElementById('portal-cp-error');
  const cpSuccess = document.getElementById('portal-cp-success');

  let currentUser = null;
  let activeClient = 'claude-code';
  let tokenVisible = false;

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function flashButton(btn, label) {
    const span = btn.querySelector('span');
    const prev = span ? span.textContent : '';
    if (span) span.textContent = label;
    setTimeout(() => {
      if (span) span.textContent = prev;
    }, 1500);
  }

  function switchAuthMode(mode) {
    authModeTabs.forEach((t) => t.classList.toggle('active', t.dataset.mode === mode));
    loginError.classList.add('hidden');
    registerError.classList.add('hidden');
    if (mode === 'register') {
      loginForm.classList.add('hidden');
      registerForm.classList.remove('hidden');
      setTimeout(() => regUsername && regUsername.focus(), 40);
    } else {
      registerForm.classList.add('hidden');
      loginForm.classList.remove('hidden');
      setTimeout(() => loginUsername && loginUsername.focus(), 40);
    }
  }

  authModeTabs.forEach((tab) => {
    tab.addEventListener('click', () => switchAuthMode(tab.dataset.mode));
  });

  // Allow deep-linking to /account?mode=register
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('mode') === 'register') {
    switchAuthMode('register');
  }

  function buildSnippet(client, token) {
    const t = token || 'YOUR_MCP_TOKEN';
    if (client === 'claude-code') {
      return {
        desc: 'Run this command in your terminal to connect Claude Code with your personal access token:',
        code: `claude mcp add --transport http documcp "${mcpUrl}" \\\n  --header "Authorization: Bearer ${t}"`,
      };
    }
    if (client === 'cursor') {
      return {
        desc: 'Add this to ~/.cursor/mcp.json (or Windsurf MCP config):',
        code: JSON.stringify(
          {
            mcpServers: {
              documcp: {
                url: mcpUrl,
                headers: {
                  Authorization: `Bearer ${t}`,
                },
              },
            },
          },
          null,
          2
        ),
      };
    }
    if (client === 'vscode') {
      return {
        desc: 'Add this to .vscode/mcp.json in your workspace:',
        code: JSON.stringify(
          {
            servers: {
              documcp: {
                type: 'http',
                url: mcpUrl,
                headers: {
                  Authorization: `Bearer ${t}`,
                },
              },
            },
          },
          null,
          2
        ),
      };
    }
    return {
      desc: 'Add this to claude_desktop_config.json:',
      code: JSON.stringify(
        {
          mcpServers: {
            documcp: {
              command: 'npx',
              args: ['mcp-remote', mcpUrl, '--header', `Authorization:Bearer ${t}`],
            },
          },
        },
        null,
        2
      ),
    };
  }

  function renderSetupSnippet() {
    const token = currentUser?.mcpToken || '';
    const { desc, code } = buildSnippet(activeClient, token);
    setupDesc.textContent = desc;
    setupCode.textContent = code;
  }

  setupTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      setupTabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      activeClient = tab.dataset.client;
      renderSetupSnippet();
    });
  });

  if (copySnippetBtn) {
    copySnippetBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(setupCode.textContent || '');
        flashButton(copySnippetBtn, 'Copied!');
      } catch {}
    });
  }

  function renderTokenUI() {
    if (!currentUser) return;
    mcpTokenInput.value = currentUser.mcpToken || '';
    mcpTokenInput.type = tokenVisible ? 'text' : 'password';
    const visSpan = toggleTokenVisBtn.querySelector('span');
    if (visSpan) visSpan.textContent = tokenVisible ? 'Hide' : 'Show';

    if (currentUser.mcpTokenCreatedAt) {
      tokenCreatedAt.textContent = `Created: ${new Date(currentUser.mcpTokenCreatedAt).toLocaleString()}`;
    } else {
      tokenCreatedAt.textContent = 'Created: —';
    }
    renderSetupSnippet();
  }

  if (toggleTokenVisBtn) {
    toggleTokenVisBtn.addEventListener('click', () => {
      tokenVisible = !tokenVisible;
      renderTokenUI();
    });
  }

  if (copyTokenBtn) {
    copyTokenBtn.addEventListener('click', async () => {
      if (!currentUser?.mcpToken) return;
      try {
        await navigator.clipboard.writeText(currentUser.mcpToken);
        flashButton(copyTokenBtn, 'Copied!');
      } catch {}
    });
  }

  if (regenerateTokenBtn) {
    regenerateTokenBtn.addEventListener('click', async () => {
      const ok = confirm(
        'Re-create your MCP access token?\n\nYour old token will stop working immediately and you will need to update your MCP client configuration.'
      );
      if (!ok) return;

      regenerateTokenBtn.disabled = true;
      tokenStatusMsg.classList.add('hidden');
      try {
        const res = await fetch('/api/auth/regenerate-token', {
          method: 'POST',
          credentials: 'same-origin',
        });
        const data = await res.json();
        if (!res.ok) {
          alert(data.error || 'Failed to regenerate token.');
        } else {
          currentUser.mcpToken = data.mcpToken;
          currentUser.mcpTokenCreatedAt = data.mcpTokenCreatedAt;
          tokenVisible = true;
          renderTokenUI();
          tokenStatusMsg.textContent = 'New MCP access token generated. Your previous token has been revoked.';
          tokenStatusMsg.classList.remove('hidden');
        }
      } catch {
        alert('Network error while regenerating token.');
      } finally {
        regenerateTokenBtn.disabled = false;
      }
    });
  }

  function stopDocsPoll() {
    if (docsPollTimer) {
      clearInterval(docsPollTimer);
      docsPollTimer = null;
    }
  }

  function closeColForm() {
    colFormCard.classList.add('hidden');
    colForm.reset();
    colEditId.value = '';
    colFormError.classList.add('hidden');
  }

  function openCreateColForm() {
    closeDocsPanel();
    colEditId.value = '';
    colFormTitle.textContent = 'Create New Collection';
    colFormSubmit.textContent = 'Create Collection';
    colDisplayName.value = '';
    colSlug.value = '';
    colDesc.value = '';
    colPrivate.checked = true;
    colFormError.classList.add('hidden');
    colFormCard.classList.remove('hidden');
    setTimeout(() => colDisplayName.focus(), 40);
  }

  function openEditColForm(col) {
    closeDocsPanel();
    colEditId.value = col.id;
    colFormTitle.textContent = `Edit Collection: ${col.displayName}`;
    colFormSubmit.textContent = 'Save Changes';
    colDisplayName.value = col.displayName;
    colSlug.value = col.name;
    colDesc.value = col.description || '';
    colPrivate.checked = Boolean(col.isPrivate);
    colFormError.classList.add('hidden');
    colFormCard.classList.remove('hidden');
  }

  function closeDocsPanel() {
    stopDocsPoll();
    activeCol = null;
    colDocsPanel.classList.add('hidden');
    collectionsGrid.classList.remove('hidden');
    uploadError.classList.add('hidden');
    uploadSuccess.classList.add('hidden');
  }

  async function openDocsPanel(col) {
    closeColForm();
    activeCol = col;
    docsColTitle.textContent = col.displayName;
    docsColSlug.textContent = col.name;
    docsColDesc.textContent = col.description || 'Upload and manage documents in this collection.';
    docsColPrivate.classList.toggle('hidden', !col.isPrivate);
    docsColPublic.classList.toggle('hidden', Boolean(col.isPrivate));
    uploadForm.reset();
    uploadError.classList.add('hidden');
    uploadSuccess.classList.add('hidden');

    collectionsGrid.classList.add('hidden');
    colDocsPanel.classList.remove('hidden');
    lucide.createIcons();
    await loadCollectionDocuments(col.id);
  }

  async function loadCollectionDocuments(collectionId) {
    try {
      const res = await fetch(`/api/collections/${collectionId}/documents`, { credentials: 'same-origin' });
      const docs = await res.json();
      if (!res.ok) throw new Error(docs.error || 'Failed to load documents');

      if (docs.length === 0) {
        docsTbody.innerHTML = '';
        docsEmpty.classList.remove('hidden');
        stopDocsPoll();
        return;
      }

      docsEmpty.classList.add('hidden');
      docsTbody.innerHTML = '';
      let hasInProgress = false;

      docs.forEach((doc) => {
        const status = doc.status || 'completed';
        if (status !== 'completed' && status !== 'error') {
          hasInProgress = true;
        }
        const statusLabel =
          status === 'completed'
            ? `<span class="public-pill" style="margin-top:0;">Ready · ${doc.chunkCount} chunks</span>`
            : status === 'error'
              ? `<span class="alert-error" style="padding:2px 8px; display:inline-block;">Error</span>`
              : `<span class="private-pill" style="margin-top:0;">${escapeHtml(status)} (${doc.progressPercent || 0}%)</span>`;

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><strong>${escapeHtml(doc.title)}</strong></td>
          <td><span class="doc-type-badge">${escapeHtml(doc.fileType || 'doc')}</span></td>
          <td>${statusLabel}</td>
          <td>
            <button type="button" class="btn btn-danger-outline btn-sm doc-del-btn" data-id="${escapeHtml(doc.id)}" data-title="${escapeHtml(doc.title)}">
              <i data-lucide="trash-2"></i>
              <span>Delete</span>
            </button>
          </td>
        `;
        tr.querySelector('.doc-del-btn').addEventListener('click', async () => {
          if (!confirm(`Delete document "${doc.title}"?`)) return;
          const delRes = await fetch(`/api/documents/${doc.id}`, {
            method: 'DELETE',
            credentials: 'same-origin',
          });
          if (delRes.ok) {
            await loadCollectionDocuments(collectionId);
            await loadUserCollections();
          } else {
            alert('Failed to delete document.');
          }
        });
        docsTbody.appendChild(tr);
      });

      lucide.createIcons();

      if (hasInProgress && !docsPollTimer) {
        docsPollTimer = setInterval(() => {
          if (activeCol) loadCollectionDocuments(activeCol.id);
        }, 2500);
      } else if (!hasInProgress) {
        stopDocsPoll();
      }
    } catch (err) {
      docsTbody.innerHTML = `<tr><td colspan="4" style="color: #fca5a5;">${escapeHtml(err.message || 'Failed to load documents')}</td></tr>`;
    }
  }

  if (newCollectionBtn) newCollectionBtn.addEventListener('click', openCreateColForm);
  if (colFormCancel) colFormCancel.addEventListener('click', closeColForm);
  if (docsBackBtn) docsBackBtn.addEventListener('click', closeDocsPanel);

  if (colForm) {
    colForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      colFormError.classList.add('hidden');
      colFormSubmit.disabled = true;

      const editId = colEditId.value.trim();
      const payload = {
        displayName: colDisplayName.value.trim(),
        name: colSlug.value.trim().toLowerCase(),
        description: colDesc.value.trim(),
        isPrivate: Boolean(colPrivate.checked),
      };

      try {
        const res = await fetch(editId ? `/api/collections/${editId}` : '/api/collections', {
          method: editId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          colFormError.textContent = data.error || 'Failed to save collection.';
          colFormError.classList.remove('hidden');
        } else {
          closeColForm();
          await loadUserCollections();
        }
      } catch {
        colFormError.textContent = 'Network error while saving collection.';
        colFormError.classList.remove('hidden');
      } finally {
        colFormSubmit.disabled = false;
      }
    });
  }

  if (uploadForm) {
    uploadForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeCol) return;
      uploadError.classList.add('hidden');
      uploadSuccess.classList.add('hidden');

      const file = uploadFile.files && uploadFile.files[0];
      if (!file) {
        uploadError.textContent = 'Please select a file to upload.';
        uploadError.classList.remove('hidden');
        return;
      }

      uploadSubmit.disabled = true;
      try {
        const formData = new FormData();
        formData.append('file', file);
        if (uploadTitle.value.trim()) {
          formData.append('title', uploadTitle.value.trim());
        }

        const res = await fetch(`/api/collections/${activeCol.id}/upload`, {
          method: 'POST',
          credentials: 'same-origin',
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) {
          uploadError.textContent = data.error || 'Upload failed.';
          uploadError.classList.remove('hidden');
        } else {
          uploadForm.reset();
          uploadSuccess.textContent = data.message || 'Upload started — vectorization is running in the background.';
          uploadSuccess.classList.remove('hidden');
          await loadCollectionDocuments(activeCol.id);
          await loadUserCollections();
        }
      } catch {
        uploadError.textContent = 'Network error during file upload.';
        uploadError.classList.remove('hidden');
      } finally {
        uploadSubmit.disabled = false;
      }
    });
  }

  async function loadUserCollections() {
    try {
      const res = await fetch('/api/collections?mine=1', { credentials: 'same-origin' });
      const cols = await res.json();
      if (!res.ok) throw new Error(cols.error || 'Failed to load collections');

      if (cols.length === 0) {
        collectionsGrid.innerHTML =
          '<div class="catalog-empty"><h3>You have not created any collections yet</h3><p>Click "New Collection" above to upload your own public or private documentation.</p></div>';
        return;
      }

      collectionsGrid.innerHTML = '';
      cols.forEach((col) => {
        const card = document.createElement('article');
        card.className = 'catalog-card';
        card.innerHTML = `
          <div class="catalog-card-top">
            <div>
              <h3>${escapeHtml(col.displayName)}</h3>
              ${col.isPrivate ? '<span class="private-pill"><i data-lucide="lock"></i> Private (Only me)</span>' : '<span class="public-pill"><i data-lucide="globe"></i> Public</span>'}
            </div>
            <button type="button" class="slug-pill" data-slug="${escapeHtml(col.name)}" title="Copy collection slug">
              <span>${escapeHtml(col.name)}</span>
              <i data-lucide="copy"></i>
            </button>
          </div>
          <p class="catalog-desc">${escapeHtml(col.description || 'Indexed documentation library.')}</p>
          <div class="catalog-meta">
            <span><i data-lucide="file-text"></i> ${col.documentCount} doc${col.documentCount === 1 ? '' : 's'}</span>
            <span><i data-lucide="database"></i> ${col.chunkCount.toLocaleString()} chunks</span>
          </div>
          <div class="portal-card-actions">
            <button type="button" class="btn btn-primary btn-sm col-manage-btn">
              <i data-lucide="upload-cloud"></i>
              <span>Documents &amp; Upload</span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm col-edit-btn">
              <i data-lucide="edit-3"></i>
              <span>Edit</span>
            </button>
            <button type="button" class="btn btn-danger-outline btn-sm col-delete-btn" title="Delete collection">
              <i data-lucide="trash-2"></i>
            </button>
          </div>
        `;
        const slugBtn = card.querySelector('.slug-pill');
        if (slugBtn) {
          slugBtn.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(col.name);
              const span = slugBtn.querySelector('span');
              if (span) {
                span.textContent = 'Copied!';
                setTimeout(() => {
                  span.textContent = col.name;
                }, 1200);
              }
            } catch {}
          });
        }
        card.querySelector('.col-manage-btn').addEventListener('click', () => openDocsPanel(col));
        card.querySelector('.col-edit-btn').addEventListener('click', () => openEditColForm(col));
        card.querySelector('.col-delete-btn').addEventListener('click', async () => {
          if (!confirm(`Delete collection "${col.displayName}" and all its documents?`)) return;
          const delRes = await fetch(`/api/collections/${col.id}`, {
            method: 'DELETE',
            credentials: 'same-origin',
          });
          if (delRes.ok) {
            await loadUserCollections();
          } else {
            alert('Failed to delete collection.');
          }
        });
        collectionsGrid.appendChild(card);
      });
      lucide.createIcons();
    } catch {
      collectionsGrid.innerHTML =
        '<div class="catalog-empty"><h3>Failed to load your collections</h3></div>';
    }
  }

  function showPortal(user) {
    currentUser = user;
    loadingEl.classList.add('hidden');
    authView.classList.add('hidden');
    portalView.classList.remove('hidden');
    navLogoutBtn.classList.remove('hidden');
    navAdminLink.classList.toggle('hidden', user.role !== 'admin');

    portalUsername.textContent = user.username;
    portalRoleBadge.textContent = user.role === 'admin' ? 'Administrator' : 'Registered User';
    portalEmail.textContent = user.email
      ? `${user.email} · Your personal MCP access token unlocks all private collections.`
      : 'Your personal MCP access token unlocks all private documentation collections.';

    renderTokenUI();
    loadUserCollections();
    lucide.createIcons();
  }

  function showAuth() {
    currentUser = null;
    loadingEl.classList.add('hidden');
    portalView.classList.add('hidden');
    authView.classList.remove('hidden');
    navLogoutBtn.classList.add('hidden');
    navAdminLink.classList.add('hidden');
    lucide.createIcons();
  }

  async function init() {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      const data = await res.json();
      if (data.authenticated && data.user) {
        showPortal(data.user);
      } else {
        showAuth();
      }
    } catch {
      showAuth();
    }
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    loginSubmit.disabled = true;
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: loginUsername.value.trim(),
          password: loginPassword.value,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        loginError.textContent = data.error || 'Sign in failed.';
        loginError.classList.remove('hidden');
      } else {
        loginPassword.value = '';
        showPortal(data.user);
      }
    } catch {
      loginError.textContent = 'Network error while signing in.';
      loginError.classList.remove('hidden');
    } finally {
      loginSubmit.disabled = false;
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    registerError.classList.add('hidden');
    if (regPassword.value !== regPasswordConfirm.value) {
      registerError.textContent = 'Passwords do not match.';
      registerError.classList.remove('hidden');
      return;
    }
    registerSubmit.disabled = true;
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: regUsername.value.trim(),
          email: regEmail.value.trim() || null,
          password: regPassword.value,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        registerError.textContent = data.error || 'Registration failed.';
        registerError.classList.remove('hidden');
      } else {
        regPassword.value = '';
        regPasswordConfirm.value = '';
        tokenVisible = true;
        showPortal(data.user);
      }
    } catch {
      registerError.textContent = 'Network error during registration.';
      registerError.classList.remove('hidden');
    } finally {
      registerSubmit.disabled = false;
    }
  });

  navLogoutBtn.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    showAuth();
  });

  togglePwPanelBtn.addEventListener('click', () => {
    changePwPanel.classList.toggle('hidden');
    cpError.classList.add('hidden');
    cpSuccess.classList.add('hidden');
  });

  cancelPwPanelBtn.addEventListener('click', () => {
    changePwPanel.classList.add('hidden');
    changePwForm.reset();
  });

  changePwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    cpError.classList.add('hidden');
    cpSuccess.classList.add('hidden');
    if (cpNew.value !== cpConfirm.value) {
      cpError.textContent = 'New passwords do not match.';
      cpError.classList.remove('hidden');
      return;
    }
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          currentPassword: cpCurrent.value,
          newPassword: cpNew.value,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        cpError.textContent = data.error || 'Failed to update password.';
        cpError.classList.remove('hidden');
      } else {
        cpSuccess.textContent = 'Password updated successfully.';
        cpSuccess.classList.remove('hidden');
        changePwForm.reset();
      }
    } catch {
      cpError.textContent = 'Network error while updating password.';
      cpError.classList.remove('hidden');
    }
  });

  init();
});
