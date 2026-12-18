document.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons();

  const mcpUrl = `${window.location.origin}/api/mcp`;
  const endpointEl = document.getElementById('mcp-endpoint-url');
  const copyEndpointBtn = document.getElementById('copy-endpoint-btn');
  const statusDot = document.getElementById('server-status-dot');
  const statusText = document.getElementById('server-status-text');
  const accessBadge = document.getElementById('mcp-access-badge');
  const userAccountLabel = document.getElementById('user-account-label');
  const adminPanelLink = document.getElementById('admin-panel-link');

  const heroCollectionsCount = document.getElementById('hero-collections-count');
  const heroDocumentsCount = document.getElementById('hero-documents-count');
  const heroChunksCount = document.getElementById('hero-chunks-count');

  const catalogGrid = document.getElementById('catalog-grid');
  const catalogEmpty = document.getElementById('catalog-empty');
  const catalogSearchInput = document.getElementById('catalog-search-input');

  const setupTabs = document.querySelectorAll('.setup-tab');
  const setupClientDesc = document.getElementById('setup-client-desc');
  const setupCodeBlock = document.getElementById('setup-code-block');
  const copySnippetBtn = document.getElementById('copy-snippet-btn');
  const examplePromptText = document.getElementById('example-prompt-text');

  if (endpointEl) {
    endpointEl.textContent = mcpUrl;
  }

  let allCollections = [];
  let requiresToken = false;
  let activeClient = 'claude-code';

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
    }, 1600);
  }

  if (copyEndpointBtn) {
    copyEndpointBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(mcpUrl);
        flashButton(copyEndpointBtn, 'Copied!');
      } catch {}
    });
  }

  function buildSnippet(client) {
    const authHeaderObj = requiresToken
      ? { headers: { Authorization: 'Bearer YOUR_MCP_TOKEN' } }
      : {};

    if (client === 'claude-code') {
      const headerFlag = requiresToken ? ` \\\n  --header "Authorization: Bearer YOUR_MCP_TOKEN"` : '';
      return {
        desc: 'Run this command in your terminal to add the documentation MCP server to Claude Code:',
        code: `claude mcp add --transport http documcp "${mcpUrl}"${headerFlag}`,
      };
    }

    if (client === 'cursor') {
      const cfg = {
        mcpServers: {
          documcp: {
            url: mcpUrl,
            ...authHeaderObj,
          },
        },
      };
      return {
        desc: 'Add this entry to your Cursor (~/.cursor/mcp.json) or Windsurf MCP configuration file:',
        code: JSON.stringify(cfg, null, 2),
      };
    }

    if (client === 'vscode') {
      const cfg = {
        servers: {
          documcp: {
            type: 'http',
            url: mcpUrl,
            ...authHeaderObj,
          },
        },
      };
      return {
        desc: 'Add this configuration to .vscode/mcp.json in your workspace (or VS Code User Settings):',
        code: JSON.stringify(cfg, null, 2),
      };
    }

    // Claude Desktop via mcp-remote bridge
    const args = ['mcp-remote', mcpUrl];
    if (requiresToken) {
      args.push('--header', 'Authorization:Bearer YOUR_MCP_TOKEN');
    }
    const desktopCfg = {
      mcpServers: {
        documcp: {
          command: 'npx',
          args,
        },
      },
    };
    return {
      desc: 'Add this to your claude_desktop_config.json (uses npx mcp-remote to bridge Streamable HTTP):',
      code: JSON.stringify(desktopCfg, null, 2),
    };
  }

  function renderSetupSnippet() {
    const { desc, code } = buildSnippet(activeClient);
    setupClientDesc.textContent = desc;
    setupCodeBlock.textContent = code;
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
        await navigator.clipboard.writeText(setupCodeBlock.textContent || '');
        flashButton(copySnippetBtn, 'Copied!');
      } catch {}
    });
  }

  function renderCatalog(filterQuery = '') {
    const q = filterQuery.trim().toLowerCase();
    const filtered = !q
      ? allCollections
      : allCollections.filter((col) => {
          if (col.displayName.toLowerCase().includes(q)) return true;
          if (col.name.toLowerCase().includes(q)) return true;
          if ((col.description || '').toLowerCase().includes(q)) return true;
          return (col.documents || []).some((d) => d.title.toLowerCase().includes(q));
        });

    if (filtered.length === 0) {
      catalogGrid.innerHTML = '';
      catalogEmpty.classList.remove('hidden');
      lucide.createIcons();
      return;
    }

    catalogEmpty.classList.add('hidden');
    catalogGrid.innerHTML = '';

    filtered.forEach((col) => {
      const card = document.createElement('article');
      card.className = 'catalog-card';

      const docs = col.documents || [];
      const docsListHtml =
        docs.length > 0
          ? `
            <details class="docs-disclosure">
              <summary>
                <span>View ${docs.length} document${docs.length === 1 ? '' : 's'}</span>
                <i data-lucide="chevron-down" style="width: 15px; height: 15px;"></i>
              </summary>
              <ul class="docs-list">
                ${docs
                  .map(
                    (d) => `
                  <li>
                    <span>${escapeHtml(d.title)}</span>
                    <span class="doc-type-badge">${escapeHtml(d.fileType || 'doc')}</span>
                  </li>`
                  )
                  .join('')}
              </ul>
            </details>
          `
          : '';

      card.innerHTML = `
        <div class="catalog-card-top">
          <div>
            <h3>${escapeHtml(col.displayName)}</h3>
            ${col.isPrivate ? '<span class="private-pill"><i data-lucide="lock"></i> Private</span>' : ''}
          </div>
          <button type="button" class="slug-pill" data-slug="${escapeHtml(col.name)}" title="Copy collection slug">
            <span>${escapeHtml(col.name)}</span>
            <i data-lucide="copy"></i>
          </button>
        </div>
        <p class="catalog-desc">${escapeHtml(col.description || 'Indexed documentation library ready for semantic MCP search.')}</p>
        <div class="catalog-meta">
          <span><i data-lucide="file-text"></i> ${col.documentCount} doc${col.documentCount === 1 ? '' : 's'}</span>
          <span><i data-lucide="database"></i> ${col.chunkCount.toLocaleString()} chunks</span>
        </div>
        ${docsListHtml}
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

      catalogGrid.appendChild(card);
    });

    lucide.createIcons();
  }

  if (catalogSearchInput) {
    catalogSearchInput.addEventListener('input', () => {
      renderCatalog(catalogSearchInput.value);
    });
  }

  async function loadHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      if (data.status === 'healthy') {
        statusDot.className = 'status-dot online';
        statusText.textContent = 'MCP Online';
      } else {
        statusDot.className = 'status-dot offline';
        statusText.textContent = 'Degraded';
      }
    } catch {
      statusDot.className = 'status-dot offline';
      statusText.textContent = 'Offline';
    }
  }

  async function checkUserSession() {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      const data = await res.json();
      if (data.authenticated && data.user) {
        if (userAccountLabel) {
          userAccountLabel.textContent = `${data.user.username} · Token`;
        }
        if (adminPanelLink && data.user.role === 'admin') {
          adminPanelLink.classList.remove('hidden');
        }
      }
    } catch {}
  }

  async function loadCatalog() {
    try {
      const res = await fetch('/api/public/catalog', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Failed to load catalog');
      const data = await res.json();

      allCollections = data.collections || [];
      requiresToken = Boolean(data.mcp?.requiresToken);

      heroCollectionsCount.textContent = String(data.stats?.collectionsCount ?? allCollections.length);
      heroDocumentsCount.textContent = String(data.stats?.documentsCount ?? 0);
      heroChunksCount.textContent = Number(data.stats?.chunksCount ?? 0).toLocaleString();

      if (requiresToken && accessBadge) {
        accessBadge.innerHTML = '<i data-lucide="key-round"></i><span>Token-Protected Streamable HTTP MCP Server</span>';
      }

      if (allCollections.length > 0 && examplePromptText) {
        examplePromptText.textContent = `"Search the '${allCollections[0].name}' documentation via MCP for getting started and key concepts."`;
      }

      renderSetupSnippet();
      renderCatalog(catalogSearchInput ? catalogSearchInput.value : '');
    } catch (err) {
      catalogGrid.innerHTML =
        '<div class="catalog-empty"><h3>Could not load documentation catalog</h3><p>Please check that the server is running and try refreshing.</p></div>';
    }
  }

  renderSetupSnippet();
  loadHealth();
  checkUserSession();
  loadCatalog();
});
