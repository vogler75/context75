// Intercept all fetch requests to automatically add X-API-Token header
const originalFetch = window.fetch;
let isPrompting = false;
let promptPromise = null;

async function promptForToken() {
  if (isPrompting) {
    return promptPromise;
  }
  
  isPrompting = true;
  promptPromise = new Promise((resolve) => {
    setTimeout(() => {
      const currentToken = localStorage.getItem('docu_mcp_api_token') || '';
      const newToken = prompt("This Doc server requires authentication. Please enter your API Token:", currentToken);
      if (newToken !== null && newToken.trim() !== '') {
        localStorage.setItem('docu_mcp_api_token', newToken.trim());
        resolve(newToken.trim());
      } else {
        resolve(null);
      }
      isPrompting = false;
      promptPromise = null;
    }, 50);
  });
  
  return promptPromise;
}

window.fetch = async function (input, init) {
  const token = localStorage.getItem('docu_mcp_api_token');
  if (token) {
    init = init || {};
    init.headers = init.headers || {};
    if (init.headers instanceof Headers) {
      init.headers.set('X-API-Token', token);
    } else if (Array.isArray(init.headers)) {
      const index = init.headers.findIndex(h => h[0].toLowerCase() === 'x-api-token');
      if (index > -1) {
        init.headers[index][1] = token;
      } else {
        init.headers.push(['X-API-Token', token]);
      }
    } else {
      init.headers['X-API-Token'] = token;
    }
  }
  
  const response = await originalFetch(input, init);
  
  // If unauthorized, prompt for token and retry (except for health checks)
  if (response.status === 401 && !input.toString().endsWith('/health')) {
    const tokenBeforePrompt = localStorage.getItem('docu_mcp_api_token') || '';
    const newToken = await promptForToken();
    const currentStoredToken = localStorage.getItem('docu_mcp_api_token') || '';
    
    // If the token changed (entered by this prompt or a parallel one), retry
    if (currentStoredToken && currentStoredToken !== tokenBeforePrompt) {
      init = init || {};
      init.headers = init.headers || {};
      if (init.headers instanceof Headers) {
        init.headers.set('X-API-Token', currentStoredToken);
      } else if (Array.isArray(init.headers)) {
        const index = init.headers.findIndex(h => h[0].toLowerCase() === 'x-api-token');
        if (index > -1) {
          init.headers[index][1] = currentStoredToken;
        } else {
          init.headers.push(['X-API-Token', currentStoredToken]);
        }
      } else {
        init.headers['X-API-Token'] = currentStoredToken;
      }
      return originalFetch(input, init);
    }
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

  // Copy MCP Connection Button
  const copyMcpUriBtn = document.getElementById('copy-mcp-uri');

  // Collections Tab elements
  const collectionsList = document.getElementById('collections-list');
  const collectionsDetailView = document.getElementById('collection-details');
  const backToCollectionsBtn = document.getElementById('back-to-collections-btn');
  const detailDisplayName = document.getElementById('detail-display-name');
  const detailSlug = document.getElementById('detail-slug');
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

  // Handle API token setup button
  const setTokenBtn = document.getElementById('set-token-btn');
  if (setTokenBtn) {
    setTokenBtn.addEventListener('click', () => {
      const currentToken = localStorage.getItem('docu_mcp_api_token') || '';
      const newToken = prompt("Enter API Authentication Token (leave blank to clear):", currentToken);
      if (newToken !== null) {
        if (newToken.trim() === '') {
          localStorage.removeItem('docu_mcp_api_token');
          alert("API Token cleared.");
        } else {
          localStorage.setItem('docu_mcp_api_token', newToken.trim());
          alert("API Token saved!");
        }
        location.reload();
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
    mcpBadgeText.innerText = `MCP Active (Port ${window.location.port || '80'})`;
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
      }
    });
  });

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

  // Set Interval for Health Ping (every 10s)
  checkHealth();
  loadStats();
  setInterval(checkHealth, 10000);

  refreshStatsBtn.addEventListener('click', () => {
    checkHealth();
    loadStats();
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
            <span class="col-card-slug">${col.name}</span>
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

    try {
      const response = await fetch('/api/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, displayName, description })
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

    try {
      const response = await fetch(`/api/collections/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, displayName, description })
      });

      const result = await response.json();

      if (response.ok) {
        closeEditModal();
        
        // If we are currently looking at this collection's details, update the UI
        if (activeCollection && activeCollection.id === id) {
          activeCollection = result;
          detailDisplayName.innerText = result.displayName;
          detailSlug.innerText = result.name;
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

});
