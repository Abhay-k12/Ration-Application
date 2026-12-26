(function () {
    const state = {
        rootId: null,
        initialized: false,
        contacts: [],
        activePeer: null,
        messages: [],
        filterRole: 'ALL',
        searchTerm: '',
        pendingFile: null,
        pendingPreviewUrl: null,
        sseConnected: false,
        sseAbortController: null,
        reconnectDelayMs: 2000,
        attachmentUrlCache: {},
        cameraStream: null,
        capturedBlob: null,
        editingMessageId: null
    };

    function escapeText(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function getCurrentUsername() {
        return (typeof getUsername === 'function' ? getUsername() : sessionStorage.getItem('username')) || '';
    }

    function getCurrentFullName() {
        const fn = (typeof getFullName === 'function' ? getFullName() : sessionStorage.getItem('fullName')) || '';
        return fn.trim() || getCurrentUsername() || 'User';
    }

    function getCurrentDistrict() {
        return (typeof getStateDistrictCode === 'function' ? getStateDistrictCode() : sessionStorage.getItem('stateDistrictCode')) || '';
    }

    function getInitials(name) {
        const clean = String(name || '?').trim();
        const parts = clean.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
            return (parts[0][0] + parts[1][0]).toUpperCase();
        }
        return clean.substring(0, 2).toUpperCase();
    }

    function formatShortTime(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        const now = new Date();
        if (d.toDateString() === now.toDateString()) {
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        if (d.toDateString() === yesterday.toDateString()) {
            return 'Yesterday';
        }
        return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
    }

    function formatBubbleTime(ts) {
        if (!ts) return '';
        return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function formatDateDivider(ts) {
        const d = new Date(ts);
        const now = new Date();
        if (d.toDateString() === now.toDateString()) return 'Today';
        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
        return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
    }

    function formatBytes(bytes) {
        const num = Number(bytes || 0);
        if (num < 1024) return `${num} B`;
        if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
        return `${(num / (1024 * 1024)).toFixed(2)} MB`;
    }

    function isChatModuleVisible() {
        const mod = document.getElementById('moduleChat');
        return Boolean(mod && mod.classList.contains('active'));
    }

    function updateNavUnreadBadge() {
        const badge = document.getElementById('chatNavUnreadBadge');
        if (!badge) return;
        const total = state.contacts.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
        if (total > 0) {
            badge.textContent = total > 99 ? '99+' : String(total);
            badge.classList.add('visible');
        } else {
            badge.textContent = '';
            badge.classList.remove('visible');
        }
    }

    async function refreshUnreadBadgeOnly() {
        try {
            const res = await apiRequest('/chat/unreadCount', 'GET');
            if (res && res.success) {
                const badge = document.getElementById('chatNavUnreadBadge');
                if (!badge) return;
                const count = Number(res.unreadCount || 0);
                if (count > 0) {
                    badge.textContent = count > 99 ? '99+' : String(count);
                    badge.classList.add('visible');
                } else {
                    badge.textContent = '';
                    badge.classList.remove('visible');
                }
            }
        } catch (err) {
            console.debug('[CHAT] Unread count check error:', err);
        }
    }

    function renderLayout(root) {
        const meName = getCurrentFullName();
        const meDistrict = getCurrentDistrict() || 'Region';
        root.innerHTML = `
            <div class="chat-shell" id="chatShell">
                <!-- Contacts Column -->
                <div class="chat-contacts-pane">
                    <div class="chat-pane-header">
                        <div class="chat-me-summary">
                            <div class="chat-me-avatar" id="chatMeAvatar">${escapeText(getInitials(meName))}</div>
                            <div class="chat-me-meta">
                                <div class="chat-me-title" id="chatMeTitle">${escapeText(meName)}</div>
                                <div class="chat-me-sub">
                                    <span class="chat-live-dot" id="chatLiveDot"></span>
                                    <span id="chatLiveText">Connecting...</span>
                                    <span>·</span>
                                    <span id="chatMeDistrict">${escapeText(meDistrict)}</span>
                                </div>
                            </div>
                        </div>
                        <button type="button" class="chat-icon-btn" title="Refresh contacts" id="chatRefreshContactsBtn">
                            <i class="ri-refresh-line"></i>
                        </button>
                    </div>

                    <div class="chat-search-wrap">
                        <div class="chat-search-box">
                            <i class="ri-search-line"></i>
                            <input type="text" id="chatContactSearch" placeholder="Search or start new chat">
                        </div>
                        <div class="chat-filter-pills" id="chatFilterPills">
                            <button type="button" class="chat-filter-pill active" data-role="ALL">All</button>
                            <button type="button" class="chat-filter-pill" data-role="ADMIN">Admins</button>
                            <button type="button" class="chat-filter-pill" data-role="DISTRIBUTOR">Distributors</button>
                        </div>
                    </div>

                    <div class="chat-contacts-list" id="chatContactsList">
                        <p style="text-align:center; color:#64748b; padding:30px; font-size:13px;">Loading contacts...</p>
                    </div>
                </div>

                <!-- Conversation Column -->
                <div class="chat-thread-pane" id="chatThreadPane">
                    <div class="chat-empty-state" id="chatEmptyState">
                        <div class="chat-empty-illustration"><i class="ri-message-3-line"></i></div>
                        <h3>Smart-Ration Messaging</h3>
                        <p>Select an Admin or District Distributor from the contact list to view chat history and send text messages, live camera photos, gallery images, or official documents.</p>
                    </div>

                    <div id="chatActiveThread" style="display:none; flex-direction:column; height:100%; min-height:0;">
                        <div class="chat-thread-header">
                            <div class="chat-peer-info">
                                <button type="button" class="chat-mobile-back" id="chatMobileBackBtn" title="Back to contacts">
                                    <i class="ri-arrow-left-line"></i>
                                </button>
                                <div class="chat-contact-avatar role-distributor" id="chatPeerAvatar">?</div>
                                <div style="min-width:0;">
                                    <div class="chat-peer-name" id="chatPeerName">Contact</div>
                                    <div class="chat-peer-sub" id="chatPeerSub">--</div>
                                </div>
                            </div>
                            <div class="chat-header-actions">
                                <button type="button" class="chat-header-menu-btn" id="chatThreadMenuBtn" title="Conversation options">
                                    <i class="ri-more-2-fill"></i>
                                </button>
                                <div class="chat-dropdown-menu" id="chatThreadMenu">
                                    <button type="button" class="chat-dropdown-item danger" id="chatClearChatBtn">
                                        <i class="ri-eraser-line"></i> Clear chat
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div class="chat-messages-area" id="chatMessagesArea"></div>

                        <div class="chat-edit-banner" id="chatEditBanner">
                            <div class="chat-edit-banner-body">
                                <div class="chat-edit-banner-title">Editing message</div>
                                <div class="chat-edit-banner-text" id="chatEditBannerText"></div>
                            </div>
                            <button type="button" class="chat-attachment-remove" id="chatCancelEditBtn" title="Cancel edit">
                                <i class="ri-close-line"></i>
                            </button>
                        </div>

                        <div class="chat-attachment-preview" id="chatAttachmentPreview">
                            <div class="chat-attachment-preview-info" id="chatAttachmentPreviewInfo"></div>
                            <button type="button" class="chat-attachment-remove" id="chatClearAttachmentBtn" title="Remove attachment">
                                <i class="ri-close-line"></i>
                            </button>
                        </div>

                        <div class="chat-composer">
                            <input type="file" id="chatDocInput" style="display:none;" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.ppt,.pptx,.zip">
                            <input type="file" id="chatPhotoInput" style="display:none;" accept="image/*">

                            <button type="button" class="chat-tool-btn" id="chatDocBtn" title="Send Document (PDF, Word, Excel, etc.)">
                                <i class="ri-attachment-2"></i>
                            </button>
                            <button type="button" class="chat-tool-btn" id="chatGalleryBtn" title="Select Photo from Gallery">
                                <i class="ri-image-add-line"></i>
                            </button>
                            <button type="button" class="chat-tool-btn" id="chatCameraBtn" title="Capture Live Photo">
                                <i class="ri-camera-line"></i>
                            </button>

                            <textarea id="chatMessageInput" class="chat-text-input" rows="1" placeholder="Type a message..."></textarea>

                            <button type="button" class="chat-send-btn" id="chatSendBtn" title="Send message">
                                <i class="ri-send-plane-2-fill"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Live Photo Capture Modal -->
            <div class="chat-modal-backdrop" id="chatCameraModal">
                <div class="chat-camera-dialog">
                    <h4 style="color:#1e3a8a; margin:0; display:flex; align-items:center; justify-content:center; gap:8px;">
                        <i class="ri-camera-line"></i> Capture Photo
                    </h4>
                    <div class="chat-camera-stage">
                        <video id="chatCameraVideo" autoplay playsinline></video>
                        <canvas id="chatCameraCanvas" style="display:none;"></canvas>
                        <img id="chatCameraPreview" style="display:none;" alt="Captured preview">
                    </div>
                    <div class="chat-camera-actions">
                        <button type="button" class="chat-btn-muted" id="chatCameraCancelBtn">Cancel</button>
                        <button type="button" class="chat-btn-primary" id="chatCameraCaptureBtn">
                            <i class="ri-camera-fill"></i> Capture
                        </button>
                        <button type="button" class="chat-btn-muted" id="chatCameraRetakeBtn" style="display:none;">
                            <i class="ri-refresh-line"></i> Retake
                        </button>
                        <button type="button" class="chat-btn-success" id="chatCameraUseBtn" style="display:none;">
                            <i class="ri-check-line"></i> Attach Photo
                        </button>
                    </div>
                </div>
            </div>

            <!-- Image Lightbox Modal -->
            <div class="chat-modal-backdrop" id="chatLightboxModal">
                <div class="chat-lightbox-dialog">
                    <img id="chatLightboxImg" src="" alt="Attachment preview">
                    <div class="chat-lightbox-bar">
                        <span id="chatLightboxName">Photo</span>
                        <button type="button" class="chat-btn-success" id="chatLightboxDownloadBtn">
                            <i class="ri-download-2-line"></i> Download
                        </button>
                        <button type="button" class="chat-btn-muted" id="chatLightboxCloseBtn">Close</button>
                    </div>
                </div>
            </div>
        `;
    }

    function updateConnectionIndicator() {
        const dot = document.getElementById('chatLiveDot');
        const txt = document.getElementById('chatLiveText');
        const meTitle = document.getElementById('chatMeTitle');
        const meAvatar = document.getElementById('chatMeAvatar');
        const meDistrict = document.getElementById('chatMeDistrict');

        const meName = getCurrentFullName();
        if (meTitle) meTitle.textContent = meName;
        if (meAvatar) meAvatar.textContent = getInitials(meName);
        if (meDistrict) meDistrict.textContent = getCurrentDistrict() || 'Region';

        if (dot) dot.classList.toggle('connected', state.sseConnected);
        if (txt) txt.textContent = state.sseConnected ? 'Live' : 'Syncing';
    }

    function bindEvents() {
        document.getElementById('chatRefreshContactsBtn')?.addEventListener('click', loadContacts);
        document.getElementById('chatContactSearch')?.addEventListener('input', (e) => {
            state.searchTerm = e.target.value.trim().toLowerCase();
            renderContacts();
        });

        document.querySelectorAll('#chatFilterPills .chat-filter-pill').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('#chatFilterPills .chat-filter-pill').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                state.filterRole = btn.getAttribute('data-role') || 'ALL';
                renderContacts();
            });
        });

        document.getElementById('chatMobileBackBtn')?.addEventListener('click', () => {
            document.getElementById('chatShell')?.classList.remove('mobile-thread-open');
        });

        document.getElementById('chatDocBtn')?.addEventListener('click', () => {
            document.getElementById('chatDocInput')?.click();
        });
        document.getElementById('chatGalleryBtn')?.addEventListener('click', () => {
            document.getElementById('chatPhotoInput')?.click();
        });
        document.getElementById('chatCameraBtn')?.addEventListener('click', openCameraModal);

        document.getElementById('chatDocInput')?.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                setPendingAttachment(e.target.files[0]);
            }
            e.target.value = '';
        });

        document.getElementById('chatPhotoInput')?.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                setPendingAttachment(e.target.files[0]);
            }
            e.target.value = '';
        });

        document.getElementById('chatClearAttachmentBtn')?.addEventListener('click', clearPendingAttachment);
        document.getElementById('chatCancelEditBtn')?.addEventListener('click', cancelEditingMessage);
        document.getElementById('chatSendBtn')?.addEventListener('click', sendCurrentMessage);

        document.getElementById('chatThreadMenuBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            closeAllBubbleMenus();
            document.getElementById('chatThreadMenu')?.classList.toggle('open');
        });
        document.getElementById('chatClearChatBtn')?.addEventListener('click', () => {
            document.getElementById('chatThreadMenu')?.classList.remove('open');
            clearActiveChat();
        });

        document.addEventListener('click', () => {
            document.getElementById('chatThreadMenu')?.classList.remove('open');
            closeAllBubbleMenus();
        });

        const textInput = document.getElementById('chatMessageInput');
        if (textInput) {
            textInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendCurrentMessage();
                } else if (e.key === 'Escape' && state.editingMessageId) {
                    cancelEditingMessage();
                }
            });
            textInput.addEventListener('input', () => {
                textInput.style.height = 'auto';
                textInput.style.height = Math.min(textInput.scrollHeight, 110) + 'px';
            });
        }

        // Camera modal events
        document.getElementById('chatCameraCancelBtn')?.addEventListener('click', closeCameraModal);
        document.getElementById('chatCameraCaptureBtn')?.addEventListener('click', captureLivePhoto);
        document.getElementById('chatCameraRetakeBtn')?.addEventListener('click', retakeLivePhoto);
        document.getElementById('chatCameraUseBtn')?.addEventListener('click', attachCapturedPhoto);

        // Lightbox events
        document.getElementById('chatLightboxCloseBtn')?.addEventListener('click', closeLightbox);
        document.getElementById('chatLightboxModal')?.addEventListener('click', (e) => {
            if (e.target.id === 'chatLightboxModal') closeLightbox();
        });
    }

    function setPendingAttachment(file) {
        if (file.size > 10 * 1024 * 1024) {
            if (typeof showCustomModal === 'function') {
                showCustomModal('Selected file exceeds the 10 MB limit.', 'File Too Large');
            } else {
                alert('Selected file exceeds the 10 MB limit.');
            }
            return;
        }
        clearPendingAttachment();
        state.pendingFile = file;

        const bar = document.getElementById('chatAttachmentPreview');
        const info = document.getElementById('chatAttachmentPreviewInfo');
        if (!bar || !info) return;

        const isImg = (file.type && file.type.startsWith('image/')) || /\.(jpg|jpeg|png|gif|webp)$/i.test(file.name);
        if (isImg) {
            state.pendingPreviewUrl = URL.createObjectURL(file);
            info.innerHTML = `
                <img class="chat-attachment-thumb" src="${state.pendingPreviewUrl}" alt="preview">
                <div style="min-width:0;">
                    <div class="chat-doc-name">${escapeText(file.name)}</div>
                    <div class="chat-doc-size">${formatBytes(file.size)} · Image ready to send</div>
                </div>
            `;
        } else {
            info.innerHTML = `
                <div class="chat-doc-icon"><i class="ri-file-text-line"></i></div>
                <div style="min-width:0;">
                    <div class="chat-doc-name">${escapeText(file.name)}</div>
                    <div class="chat-doc-size">${formatBytes(file.size)} · Document ready to send</div>
                </div>
            `;
        }
        bar.classList.add('visible');
    }

    function clearPendingAttachment() {
        if (state.pendingPreviewUrl) {
            URL.revokeObjectURL(state.pendingPreviewUrl);
            state.pendingPreviewUrl = null;
        }
        state.pendingFile = null;
        const bar = document.getElementById('chatAttachmentPreview');
        const info = document.getElementById('chatAttachmentPreviewInfo');
        if (bar) bar.classList.remove('visible');
        if (info) info.innerHTML = '';
    }

    async function loadContacts() {
        try {
            updateConnectionIndicator();
            const res = await apiRequest('/chat/contacts', 'GET');
            if (res && res.success && Array.isArray(res.contacts)) {
                state.contacts = res.contacts;
                renderContacts();
                updateNavUnreadBadge();
            }
        } catch (err) {
            console.error('[CHAT] Failed to load contacts:', err);
        }
    }

    function renderContacts() {
        const container = document.getElementById('chatContactsList');
        if (!container) return;

        const filtered = state.contacts.filter((c) => {
            if (state.filterRole !== 'ALL' && c.role !== state.filterRole) return false;
            if (state.searchTerm) {
                const hay = `${c.fullName || ''} ${c.username || ''} ${c.stateDistrictCode || ''} ${c.role || ''}`.toLowerCase();
                return hay.includes(state.searchTerm);
            }
            return true;
        });

        if (filtered.length === 0) {
            container.innerHTML = `
                <p style="text-align:center; color:#64748b; padding:32px 16px; font-size:13px;">
                    No matching contacts in your messaging scope.
                </p>
            `;
            return;
        }

        const myUsername = getCurrentUsername();
        container.innerHTML = '';

        filtered.forEach((contact) => {
            const isActive = state.activePeer && state.activePeer.username === contact.username;
            const roleClass = contact.role === 'ADMIN' ? 'role-admin' : 'role-distributor';
            const tagClass = contact.role === 'ADMIN' ? 'admin' : 'distributor';
            const roleLabel = contact.role === 'ADMIN' ? 'Admin' : 'Distributor';
            const unread = contact.unreadCount || 0;

            let previewIcon = '';
            if (contact.lastMessageType === 'IMAGE') previewIcon = '<i class="ri-image-line"></i>';
            else if (contact.lastMessageType === 'DOCUMENT') previewIcon = '<i class="ri-file-text-line"></i>';

            const prefix = contact.lastMessageSender === myUsername ? 'You: ' : '';
            const previewText = contact.lastMessageText
                ? `${prefix}${contact.lastMessageText}`
                : `${roleLabel} · ${contact.stateDistrictCode || 'Region'}`;

            const el = document.createElement('div');
            el.className = `chat-contact-item ${isActive ? 'active' : ''}`;
            el.onclick = () => openConversation(contact.username);
            el.innerHTML = `
                <div class="chat-contact-avatar ${roleClass}">${escapeText(getInitials(contact.fullName || contact.username))}</div>
                <div class="chat-contact-body">
                    <div class="chat-contact-top">
                        <div class="chat-contact-name">
                            ${escapeText(contact.fullName || contact.username)}
                            <span class="chat-role-tag ${tagClass}">${roleLabel}</span>
                        </div>
                        <span class="chat-contact-time ${unread > 0 ? 'unread' : ''}">
                            ${contact.lastMessageTime ? formatShortTime(contact.lastMessageTime) : escapeText(contact.stateDistrictCode || '')}
                        </span>
                    </div>
                    <div class="chat-contact-bottom">
                        <div class="chat-contact-preview">${previewIcon}<span>${escapeText(previewText)}</span></div>
                        ${unread > 0 ? `<span class="chat-unread-pill">${unread}</span>` : ''}
                    </div>
                </div>
            `;
            container.appendChild(el);
        });
    }

    async function openConversation(peerUsername) {
        const contact = state.contacts.find((c) => c.username === peerUsername);
        if (!contact) return;

        state.activePeer = contact;
        cancelEditingMessage();
        contact.unreadCount = 0;
        renderContacts();
        updateNavUnreadBadge();

        document.getElementById('chatEmptyState').style.display = 'none';
        const activeThread = document.getElementById('chatActiveThread');
        activeThread.style.display = 'flex';
        document.getElementById('chatShell')?.classList.add('mobile-thread-open');

        const avatarEl = document.getElementById('chatPeerAvatar');
        avatarEl.className = `chat-contact-avatar ${contact.role === 'ADMIN' ? 'role-admin' : 'role-distributor'}`;
        avatarEl.textContent = getInitials(contact.fullName || contact.username);
        document.getElementById('chatPeerName').textContent = contact.fullName || contact.username;
        document.getElementById('chatPeerSub').textContent =
            `@${contact.username} · ${contact.role} · ${contact.stateDistrictCode || 'Region'}`;

        const area = document.getElementById('chatMessagesArea');
        area.innerHTML = '<p style="text-align:center; color:#64748b; padding:30px; font-size:13px;">Loading conversation...</p>';

        const res = await apiRequest(`/chat/messages/${encodeURIComponent(peerUsername)}`, 'GET');
        if (res && res.success && Array.isArray(res.messages)) {
            state.messages = res.messages;
            renderMessages(true);
        } else {
            area.innerHTML = `<p style="text-align:center; color:#ef4444; padding:30px; font-size:13px;">${escapeText(res?.message || 'Unable to load conversation')}</p>`;
        }
    }

    function renderMessages(scrollToBottom = true) {
        const area = document.getElementById('chatMessagesArea');
        if (!area) return;

        if (!state.messages || state.messages.length === 0) {
            area.innerHTML = `
                <div class="chat-date-divider">No messages yet. Say hello!</div>
            `;
            return;
        }

        const myUsername = getCurrentUsername();
        area.innerHTML = '';
        let lastDateLabel = '';

        state.messages.forEach((msg) => {
            const divider = formatDateDivider(msg.createdAt);
            if (divider !== lastDateLabel) {
                const divEl = document.createElement('div');
                divEl.className = 'chat-date-divider';
                divEl.textContent = divider;
                area.appendChild(divEl);
                lastDateLabel = divider;
            }

            const isOutgoing = msg.senderUsername === myUsername;
            const row = document.createElement('div');
            row.className = `chat-bubble-row ${isOutgoing ? 'outgoing' : 'incoming'}`;

            const isDeletedAll = Boolean(msg.deletedForEveryone);

            let mediaHtml = '';
            if (!isDeletedAll && msg.messageType === 'IMAGE' && msg.attachmentId) {
                const imgId = `chat-img-${msg.attachmentId}`;
                mediaHtml = `
                    <div class="chat-bubble-image-wrap" data-att-id="${escapeText(msg.attachmentId)}" data-att-name="${escapeText(msg.attachmentName || 'Photo')}">
                        <div class="chat-image-placeholder" id="${imgId}">
                            <i class="ri-image-line"></i> Loading photo...
                        </div>
                    </div>
                `;
            } else if (!isDeletedAll && msg.messageType === 'DOCUMENT' && msg.attachmentId) {
                mediaHtml = `
                    <div class="chat-doc-card">
                        <div class="chat-doc-icon"><i class="ri-file-text-line"></i></div>
                        <div class="chat-doc-meta">
                            <div class="chat-doc-name" title="${escapeText(msg.attachmentName || 'Document')}">${escapeText(msg.attachmentName || 'Document')}</div>
                            <div class="chat-doc-size">${formatBytes(msg.attachmentSize)}</div>
                        </div>
                        <button type="button" class="chat-doc-download" data-download-id="${escapeText(msg.attachmentId)}" data-download-name="${escapeText(msg.attachmentName || 'document')}" title="Download document">
                            <i class="ri-download-2-line"></i>
                        </button>
                    </div>
                `;
            }

            let textHtml = '';
            if (isDeletedAll) {
                const deletedText = isOutgoing ? 'You deleted this message' : 'This message was deleted';
                textHtml = `<div class="chat-deleted-notice"><i class="ri-forbid-2-line"></i><span>${deletedText}</span></div>`;
            } else if (msg.text) {
                textHtml = `<div class="chat-bubble-text">${escapeText(msg.text)}</div>`;
            }

            const editedHtml = (!isDeletedAll && msg.edited) ? `<span class="chat-edited-tag">Edited</span>` : '';
            const receiptHtml = (isOutgoing && !isDeletedAll)
                ? `<span class="chat-receipt ${msg.read ? 'read' : ''}" title="${msg.read ? 'Read' : 'Sent'}">
                        <i class="${msg.read ? 'ri-check-double-line' : 'ri-check-line'}"></i>
                   </span>`
                : '';

            const editOptionHtml = (isOutgoing && !isDeletedAll)
                ? `<button type="button" class="chat-dropdown-item" data-action="edit" data-msg-id="${escapeText(msg.id)}">
                        <i class="ri-edit-line"></i> Edit
                   </button>`
                : '';
            const unsendOptionHtml = (isOutgoing && !isDeletedAll)
                ? `<button type="button" class="chat-dropdown-item danger" data-action="delete-everyone" data-msg-id="${escapeText(msg.id)}">
                        <i class="ri-arrow-go-back-line"></i> Delete for everyone
                   </button>`
                : '';

            row.innerHTML = `
                <div class="chat-bubble">
                    <button type="button" class="chat-bubble-menu-trigger" data-menu-msg-id="${escapeText(msg.id)}" title="Message actions">
                        <i class="ri-arrow-down-s-line"></i>
                    </button>
                    <div class="chat-bubble-dropdown" id="bubble-menu-${escapeText(msg.id)}">
                        ${editOptionHtml}
                        <button type="button" class="chat-dropdown-item" data-action="delete-me" data-msg-id="${escapeText(msg.id)}">
                            <i class="ri-delete-bin-line"></i> Delete for me
                        </button>
                        ${unsendOptionHtml}
                    </div>
                    ${mediaHtml}
                    ${textHtml}
                    <div class="chat-bubble-footer">
                        ${editedHtml}
                        <span>${formatBubbleTime(msg.createdAt)}</span>
                        ${receiptHtml}
                    </div>
                </div>
            `;
            area.appendChild(row);
        });

        // Wire bubble action menus
        area.querySelectorAll('.chat-bubble-menu-trigger').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const msgId = btn.getAttribute('data-menu-msg-id');
                const menu = document.getElementById(`bubble-menu-${msgId}`);
                const wasOpen = menu && menu.classList.contains('open');
                closeAllBubbleMenus();
                document.getElementById('chatThreadMenu')?.classList.remove('open');
                if (menu && !wasOpen) {
                    menu.classList.add('open');
                    btn.classList.add('active');
                }
            });
        });

        area.querySelectorAll('.chat-bubble-dropdown [data-action]').forEach((item) => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const action = item.getAttribute('data-action');
                const msgId = item.getAttribute('data-msg-id');
                closeAllBubbleMenus();
                if (action === 'edit') startEditingMessage(msgId);
                else if (action === 'delete-me') deleteSingleMessage(msgId, 'ME');
                else if (action === 'delete-everyone') deleteSingleMessage(msgId, 'EVERYONE');
            });
        });

        // Hydrate authenticated image blobs & wire clicks
        area.querySelectorAll('.chat-bubble-image-wrap').forEach((wrap) => {
            const attId = wrap.getAttribute('data-att-id');
            const attName = wrap.getAttribute('data-att-name');
            hydrateAttachmentImage(attId, wrap, attName);
        });

        area.querySelectorAll('[data-download-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
                downloadAttachment(btn.getAttribute('data-download-id'), btn.getAttribute('data-download-name'));
            });
        });

        if (scrollToBottom) {
            area.scrollTop = area.scrollHeight;
        }
    }

    async function fetchAttachmentBlobUrl(attachmentId) {
        if (state.attachmentUrlCache[attachmentId]) {
            return state.attachmentUrlCache[attachmentId];
        }
        const token = typeof getAuthToken === 'function' ? getAuthToken() : sessionStorage.getItem('jwtToken');
        const response = await fetch(`${API_BASE_URL}/chat/attachment/${encodeURIComponent(attachmentId)}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        state.attachmentUrlCache[attachmentId] = url;
        return url;
    }

    async function hydrateAttachmentImage(attachmentId, containerEl, fileName) {
        try {
            const url = await fetchAttachmentBlobUrl(attachmentId);
            containerEl.innerHTML = `<img src="${url}" alt="${escapeText(fileName)}">`;
            containerEl.onclick = () => openLightbox(attachmentId, fileName, url);
        } catch (err) {
            containerEl.innerHTML = `<div class="chat-image-placeholder"><i class="ri-error-warning-line"></i> Failed to load photo</div>`;
        }
    }

    async function downloadAttachment(attachmentId, fileName) {
        try {
            const url = await fetchAttachmentBlobUrl(attachmentId);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName || 'attachment';
            document.body.appendChild(a);
            a.click();
            a.remove();
        } catch (err) {
            if (typeof showCustomModal === 'function') {
                showCustomModal('Could not download attachment.', 'Download Error');
            }
        }
    }

    function openLightbox(attachmentId, fileName, blobUrl) {
        const modal = document.getElementById('chatLightboxModal');
        const img = document.getElementById('chatLightboxImg');
        const nameEl = document.getElementById('chatLightboxName');
        const dlBtn = document.getElementById('chatLightboxDownloadBtn');
        if (!modal || !img) return;

        img.src = blobUrl;
        if (nameEl) nameEl.textContent = fileName || 'Photo';
        if (dlBtn) {
            dlBtn.onclick = () => downloadAttachment(attachmentId, fileName);
        }
        modal.classList.add('active');
    }

    function closeLightbox() {
        document.getElementById('chatLightboxModal')?.classList.remove('active');
    }

    function closeAllBubbleMenus() {
        document.querySelectorAll('.chat-bubble-dropdown.open').forEach((m) => m.classList.remove('open'));
        document.querySelectorAll('.chat-bubble-menu-trigger.active').forEach((b) => b.classList.remove('active'));
    }

    function startEditingMessage(msgId) {
        const msg = state.messages.find((m) => m.id === msgId);
        if (!msg || msg.deletedForEveryone) return;

        state.editingMessageId = msgId;
        clearPendingAttachment();

        const banner = document.getElementById('chatEditBanner');
        const bannerText = document.getElementById('chatEditBannerText');
        const input = document.getElementById('chatMessageInput');
        const sendBtn = document.getElementById('chatSendBtn');

        if (bannerText) {
            bannerText.textContent = msg.text || (msg.attachmentName ? `[${msg.attachmentName}]` : '');
        }
        if (banner) banner.classList.add('visible');
        if (input) {
            input.value = msg.text || '';
            input.style.height = 'auto';
            input.style.height = Math.min(input.scrollHeight, 110) + 'px';
            input.focus();
        }
        if (sendBtn) {
            sendBtn.innerHTML = '<i class="ri-check-line"></i>';
            sendBtn.title = 'Save edited message';
        }
    }

    function cancelEditingMessage() {
        const wasEditing = Boolean(state.editingMessageId);
        state.editingMessageId = null;
        document.getElementById('chatEditBanner')?.classList.remove('visible');
        const sendBtn = document.getElementById('chatSendBtn');
        if (sendBtn) {
            sendBtn.innerHTML = '<i class="ri-send-plane-2-fill"></i>';
            sendBtn.title = 'Send message';
        }
        const input = document.getElementById('chatMessageInput');
        if (wasEditing && input) {
            input.value = '';
            input.style.height = 'auto';
        }
    }

    async function deleteSingleMessage(msgId, mode) {
        if (!msgId) return;
        if (mode === 'EVERYONE') {
            const ok = typeof showCustomConfirm === 'function'
                ? await showCustomConfirm('Unsend this message for everyone in this chat?', 'Delete for Everyone')
                : confirm('Unsend this message for everyone in this chat?');
            if (!ok) return;
        }
        const res = await apiRequest(`/chat/message/${encodeURIComponent(msgId)}?mode=${encodeURIComponent(mode)}`, 'DELETE');
        if (res && res.success) {
            if (mode === 'EVERYONE' && res.message) {
                handleMessageUpdatedEvent(res.message);
            } else {
                handleMessageDeletedForMeEvent({ messageId: msgId });
            }
        } else {
            const errMsg = res?.message || 'Could not delete message';
            if (typeof showCustomModal === 'function') showCustomModal(errMsg, 'Messaging Error');
        }
    }

    async function clearActiveChat() {
        if (!state.activePeer) return;
        const peerName = state.activePeer.fullName || state.activePeer.username;
        const ok = typeof showCustomConfirm === 'function'
            ? await showCustomConfirm(`Clear all messages with ${peerName} from your view?`, 'Clear Chat')
            : confirm(`Clear all messages with ${peerName} from your view?`);
        if (!ok) return;

        const res = await apiRequest(`/chat/clear/${encodeURIComponent(state.activePeer.username)}`, 'DELETE');
        if (res && res.success) {
            handleChatClearedEvent({ peerUsername: state.activePeer.username });
        } else {
            const errMsg = res?.message || 'Could not clear chat';
            if (typeof showCustomModal === 'function') showCustomModal(errMsg, 'Messaging Error');
        }
    }

    async function sendCurrentMessage() {
        if (!state.activePeer) return;
        const input = document.getElementById('chatMessageInput');
        const sendBtn = document.getElementById('chatSendBtn');
        const text = input ? input.value.trim() : '';

        if (state.editingMessageId) {
            const editingId = state.editingMessageId;
            const targetMsg = state.messages.find((m) => m.id === editingId);
            if (targetMsg && targetMsg.messageType === 'TEXT' && !text) {
                if (typeof showCustomModal === 'function') showCustomModal('Message text cannot be empty.', 'Edit Message');
                return;
            }
            if (sendBtn) sendBtn.disabled = true;
            try {
                const res = await apiRequest(`/chat/message/${encodeURIComponent(editingId)}`, 'PUT', { text });
                if (res && res.success && res.message) {
                    if (input) {
                        input.value = '';
                        input.style.height = 'auto';
                    }
                    cancelEditingMessage();
                    handleMessageUpdatedEvent(res.message);
                } else {
                    const errMsg = res?.message || 'Failed to edit message';
                    if (typeof showCustomModal === 'function') showCustomModal(errMsg, 'Edit Error');
                }
            } finally {
                if (sendBtn) sendBtn.disabled = false;
            }
            return;
        }

        const file = state.pendingFile;
        if (!text && !file) return;

        const formData = new FormData();
        formData.append('receiverUsername', state.activePeer.username);
        if (text) formData.append('text', text);
        if (file) formData.append('file', file);

        if (sendBtn) sendBtn.disabled = true;
        try {
            const res = await apiRequest('/chat/send', 'POST', formData, true);
            if (res && res.success && res.message) {
                if (input) {
                    input.value = '';
                    input.style.height = 'auto';
                }
                clearPendingAttachment();
                handleIncomingMessageEvent(res.message);
            } else {
                const msg = res?.message || 'Failed to send message';
                if (typeof showCustomModal === 'function') showCustomModal(msg, 'Messaging Error');
                else alert(msg);
            }
        } finally {
            if (sendBtn) sendBtn.disabled = false;
        }
    }

    function handleIncomingMessageEvent(msg) {
        if (!msg || !msg.id) return;
        const myUsername = getCurrentUsername();
        const peerUsername = msg.senderUsername === myUsername ? msg.receiverUsername : msg.senderUsername;

        // Append to active conversation if matching
        if (state.activePeer && state.activePeer.username === peerUsername) {
            const exists = state.messages.some((m) => m.id === msg.id);
            if (!exists) {
                state.messages.push(msg);
                renderMessages(true);
            }
            if (msg.senderUsername === peerUsername && isChatModuleVisible()) {
                apiRequest(`/chat/markRead/${encodeURIComponent(peerUsername)}`, 'POST');
            }
        }

        // Update contact preview & unread count
        const contact = state.contacts.find((c) => c.username === peerUsername);
        if (contact) {
            if (msg.deletedForEveryone) {
                contact.lastMessageText = 'This message was deleted';
            } else if (msg.messageType === 'IMAGE') {
                contact.lastMessageText = msg.text ? `Photo: ${msg.text}` : 'Photo';
            } else if (msg.messageType === 'DOCUMENT') {
                contact.lastMessageText = msg.text
                    ? `${msg.attachmentName || 'Document'} - ${msg.text}`
                    : (msg.attachmentName || 'Document');
            } else {
                contact.lastMessageText = msg.text || '';
            }
            contact.lastMessageType = msg.messageType;
            contact.lastMessageTime = msg.createdAt;
            contact.lastMessageSender = msg.senderUsername;

            const readingNow = state.activePeer && state.activePeer.username === peerUsername && isChatModuleVisible();
            if (msg.receiverUsername === myUsername && !readingNow && !msg.read && !msg.deletedForEveryone) {
                contact.unreadCount = (contact.unreadCount || 0) + 1;
            }
            state.contacts.sort((a, b) => (b.lastMessageTime || 0) - (a.lastMessageTime || 0));
            renderContacts();
            updateNavUnreadBadge();
        } else {
            loadContacts();
        }
    }

    function handleMessageUpdatedEvent(updatedMsg) {
        if (!updatedMsg || !updatedMsg.id) return;
        const idx = state.messages.findIndex((m) => m.id === updatedMsg.id);
        if (idx >= 0) {
            state.messages[idx] = updatedMsg;
            renderMessages(false);
        }
        loadContacts();
    }

    function handleMessageDeletedForMeEvent(payload) {
        if (!payload || !payload.messageId) return;
        const before = state.messages.length;
        state.messages = state.messages.filter((m) => m.id !== payload.messageId);
        if (state.messages.length !== before) {
            renderMessages(false);
        }
        loadContacts();
    }

    function handleChatClearedEvent(payload) {
        if (!payload) return;
        if (state.activePeer && (!payload.peerUsername || state.activePeer.username === payload.peerUsername)) {
            state.messages = [];
            cancelEditingMessage();
            renderMessages(false);
        }
        loadContacts();
    }

    function handleReadReceiptEvent(receipt) {
        if (!receipt || !state.activePeer) return;
        if (receipt.readerUsername === state.activePeer.username) {
            const myUsername = getCurrentUsername();
            let changed = false;
            state.messages.forEach((m) => {
                if (m.senderUsername === myUsername && !m.read) {
                    m.read = true;
                    changed = true;
                }
            });
            if (changed) {
                renderMessages(false);
            }
        }
    }

    // ===== LIVE CAMERA CAPTURE FOR CHAT =====
    async function openCameraModal() {
        const modal = document.getElementById('chatCameraModal');
        const video = document.getElementById('chatCameraVideo');
        const preview = document.getElementById('chatCameraPreview');
        const captureBtn = document.getElementById('chatCameraCaptureBtn');
        const retakeBtn = document.getElementById('chatCameraRetakeBtn');
        const useBtn = document.getElementById('chatCameraUseBtn');

        state.capturedBlob = null;
        if (video) video.style.display = 'block';
        if (preview) preview.style.display = 'none';
        if (captureBtn) captureBtn.style.display = 'inline-flex';
        if (retakeBtn) retakeBtn.style.display = 'none';
        if (useBtn) useBtn.style.display = 'none';
        if (modal) modal.classList.add('active');

        try {
            state.cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            if (video) video.srcObject = state.cameraStream;
        } catch (err) {
            closeCameraModal();
            if (typeof showCustomModal === 'function') {
                showCustomModal('Unable to access camera: ' + err.message, 'Camera Error');
            }
        }
    }

    function captureLivePhoto() {
        const video = document.getElementById('chatCameraVideo');
        const canvas = document.getElementById('chatCameraCanvas');
        const preview = document.getElementById('chatCameraPreview');
        if (!video || !canvas) return;

        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);

        canvas.toBlob((blob) => {
            if (!blob) return;
            state.capturedBlob = blob;
            if (preview) {
                preview.src = URL.createObjectURL(blob);
                preview.style.display = 'block';
            }
            video.style.display = 'none';
            document.getElementById('chatCameraCaptureBtn').style.display = 'none';
            document.getElementById('chatCameraRetakeBtn').style.display = 'inline-flex';
            document.getElementById('chatCameraUseBtn').style.display = 'inline-flex';
        }, 'image/jpeg', 0.85);
    }

    function retakeLivePhoto() {
        state.capturedBlob = null;
        const video = document.getElementById('chatCameraVideo');
        const preview = document.getElementById('chatCameraPreview');
        if (video) video.style.display = 'block';
        if (preview) preview.style.display = 'none';
        document.getElementById('chatCameraCaptureBtn').style.display = 'inline-flex';
        document.getElementById('chatCameraRetakeBtn').style.display = 'none';
        document.getElementById('chatCameraUseBtn').style.display = 'none';
    }

    function attachCapturedPhoto() {
        if (!state.capturedBlob) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const file = new File([state.capturedBlob], `camera_${stamp}.jpg`, { type: 'image/jpeg' });
        closeCameraModal();
        setPendingAttachment(file);
    }

    function closeCameraModal() {
        document.getElementById('chatCameraModal')?.classList.remove('active');
        if (state.cameraStream) {
            state.cameraStream.getTracks().forEach((t) => t.stop());
            state.cameraStream = null;
        }
    }

    // ===== SSE REAL-TIME STREAM WITH JWT HEADER =====
    async function connectSseStream() {
        const token = typeof getAuthToken === 'function' ? getAuthToken() : sessionStorage.getItem('jwtToken');
        if (!token) return;

        if (state.sseAbortController) {
            state.sseAbortController.abort();
        }
        state.sseAbortController = new AbortController();

        try {
            const response = await fetch(`${API_BASE_URL}/chat/stream`, {
                method: 'GET',
                headers: {
                    Authorization: `Bearer ${token}`,
                    Accept: 'text/event-stream'
                },
                signal: state.sseAbortController.signal
            });

            if (!response.ok || !response.body) {
                throw new Error(`Stream status ${response.status}`);
            }

            state.sseConnected = true;
            state.reconnectDelayMs = 2000;
            updateConnectionIndicator();

            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                const blocks = buffer.split(/\r?\n\r?\n/);
                buffer = blocks.pop() || '';

                for (const block of blocks) {
                    parseAndHandleSseBlock(block);
                }
            }
        } catch (err) {
            if (err.name === 'AbortError') return;
            console.debug('[CHAT-SSE] Stream disconnected, will reconnect:', err.message);
        } finally {
            state.sseConnected = false;
            updateConnectionIndicator();
            const delay = state.reconnectDelayMs;
            state.reconnectDelayMs = Math.min(state.reconnectDelayMs * 2, 15000);
            setTimeout(connectSseStream, delay);
        }
    }

    function parseAndHandleSseBlock(block) {
        if (!block || block.startsWith(':')) return;
        let eventName = 'message';
        const dataLines = [];

        block.split(/\r?\n/).forEach((line) => {
            if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
            }
        });

        if (dataLines.length === 0) return;
        const rawData = dataLines.join('\n');
        let payload;
        try {
            payload = JSON.parse(rawData);
        } catch (_) {
            return;
        }

        if (eventName === 'NEW_MESSAGE') {
            handleIncomingMessageEvent(payload);
        } else if (eventName === 'READ_RECEIPT') {
            handleReadReceiptEvent(payload);
        } else if (eventName === 'MESSAGE_UPDATED') {
            handleMessageUpdatedEvent(payload);
        } else if (eventName === 'MESSAGE_DELETED_FOR_ME') {
            handleMessageDeletedForMeEvent(payload);
        } else if (eventName === 'CHAT_CLEARED') {
            handleChatClearedEvent(payload);
        }
    }

    window.initChatModule = async function (rootId = 'chatModuleRoot') {
        if (state.initialized) {
            updateConnectionIndicator();
            await loadContacts();
            return;
        }
        const root = document.getElementById(rootId);
        if (!root) return;

        state.rootId = rootId;
        state.initialized = true;
        renderLayout(root);
        bindEvents();
        await loadContacts();
        connectSseStream();

        // Lightweight background sync if tab stays open while SSE is momentarily down
        setInterval(() => {
            if (!state.sseConnected) {
                if (isChatModuleVisible()) {
                    loadContacts();
                    if (state.activePeer) {
                        apiRequest(`/chat/messages/${encodeURIComponent(state.activePeer.username)}`, 'GET').then((res) => {
                            if (res && res.success && Array.isArray(res.messages) && res.messages.length !== state.messages.length) {
                                state.messages = res.messages;
                                renderMessages(true);
                            }
                        });
                    }
                } else {
                    refreshUnreadBadgeOnly();
                }
            }
        }, 6000);
    };

    window.openChatModuleTab = async function () {
        await window.initChatModule('chatModuleRoot');
        if (state.activePeer) {
            await openConversation(state.activePeer.username);
        }
    };

    window.openChatWithPeer = async function (peerUsername) {
        await window.initChatModule('chatModuleRoot');
        if (!peerUsername) return;
        const found = state.contacts.find((c) => c.username === peerUsername);
        if (!found) {
            await loadContacts();
        }
        await openConversation(peerUsername);
    };
})();
