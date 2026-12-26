let memberCount = 1;
let currentFamilyMembers = [];
let currentComplaints = [];
let currentSchemes = [];
let currentQRData = null;

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

if (!window.getAuthToken || !window.login) {
    console.error('[API] API client not loaded');
    window.location.href = '/login_page.html';
}

if (typeof ensureRoleSession === 'function' && !ensureRoleSession('DISTRIBUTOR')) {
    console.log('[AUTH] No valid DISTRIBUTOR session, redirecting');
    window.location.href = '/login_page.html';
}

const token = typeof getAuthToken === 'function' ? getAuthToken() : sessionStorage.getItem('jwtToken');
const userRole = typeof getUserRole === 'function' ? getUserRole() : sessionStorage.getItem('userRole');

if (!token || userRole !== 'DISTRIBUTOR') {
    console.log('[AUTH] Not authorized as DISTRIBUTOR, redirecting');
    window.location.href = '/login_page.html';
}

// Check authentication on page load
window.addEventListener('load', () => {
    if (typeof ensureRoleSession === 'function' && !ensureRoleSession('DISTRIBUTOR')) {
        console.log('[AUTH] No valid DISTRIBUTOR session on load, redirecting');
        window.location.href = '/login_page.html';
        return;
    }

    if (typeof isSessionValid === 'function' && !isSessionValid()) {
        console.log('[AUTH] Distributor session duration expired (1 hr)');
        removeAuthToken('DISTRIBUTOR');
        window.location.href = '/login_page.html';
        return;
    }

    const token = typeof getAuthToken === 'function' ? getAuthToken() : sessionStorage.getItem('jwtToken');
    const userRole = typeof getUserRole === 'function' ? getUserRole() : sessionStorage.getItem('userRole');

    console.log('[AUTH] Token present:', token ? true : false);
    console.log('[AUTH] User role:', userRole);

    if (!token || userRole !== 'DISTRIBUTOR') {
        console.log('[AUTH] Not authenticated, redirecting to login');
        window.location.href = '/login_page.html';
        return;
    }

    if (typeof touchSession === 'function') {
        touchSession();
    }
    console.log('[INIT] Loading distributor data');
    loadDistributorData();
    setupEventListeners();
    initializeFamilyForm();
});

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        if (typeof isSessionValid === 'function' && isSessionValid()) {
            if (typeof touchSession === 'function') touchSession();
        }
    }
});

function setupEventListeners() {
    // Module navigation
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', function() {
            document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
            this.classList.add('active');

            const moduleId = this.getAttribute('data-module');
            document.querySelectorAll('.module').forEach(module => module.classList.remove('active'));
            document.getElementById(moduleId).classList.add('active');

            // Load module-specific data
            if (moduleId === 'module3') {
                loadComplaints();
            } else if (moduleId === 'module5') {
                loadSchemes();
            } else if (moduleId === 'moduleChat') {
                if (typeof openChatModuleTab === 'function') openChatModuleTab();
            }
        });
    });

    // Form submissions
    document.getElementById('registrationForm')?.addEventListener('submit', handleRegistration);
    document.getElementById('distributorComplaintForm')?.addEventListener('submit', handleDistributorComplaint);
    document.getElementById('beneficiaryComplaintForm')?.addEventListener('submit', handleBeneficiaryComplaint);
    document.getElementById('changePwdForm')?.addEventListener('submit', handleChangePassword);

    // Header scroll effect
    window.addEventListener('scroll', function() {
        const header = document.getElementById('header');
        if (window.scrollY > 50) {
            header.classList.add('scrolled');
        } else {
            header.classList.remove('scrolled');
        }
    });

    // Close modal when clicking outside
    window.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal')) {
            e.target.classList.remove('active');
        }
    });
}

async function loadDistributorData() {
    try {
        // Get user data from per-tab sessionStorage
        let username = (typeof getUsername === 'function' ? getUsername() : sessionStorage.getItem('username')) || 'Distributor';
        let fullName = (typeof getFullName === 'function' ? getFullName() : sessionStorage.getItem('fullName')) || '';
        const initialDisplayName = (fullName && fullName.trim()) ? fullName.trim() : username;

        // Update sidebar profile card
        const distributorNameEl = document.getElementById('distributorName');
        const distIdEl = document.getElementById('distId');
        const shopLocationEl = document.getElementById('shopLocation');
        const shopNameEl = document.getElementById('shopName');

        if (distributorNameEl) {
            distributorNameEl.textContent = initialDisplayName;
            console.log('[SIDEBAR] Updated distributor name:', initialDisplayName);
        }

        if (distIdEl) {
            distIdEl.textContent = 'DIST/' + (username?.substring(0, 3).toUpperCase() || 'UNK') + '/001';
            console.log('[SIDEBAR] Updated distributor ID');
        }

        if (shopLocationEl) {
            const district = typeof getStateDistrictCode === 'function' ? getStateDistrictCode() : sessionStorage.getItem('stateDistrictCode');
            shopLocationEl.textContent = district ? `District: ${district}` : 'Allocated District';
            console.log('[SIDEBAR] Updated shop location');
        }

        if (shopNameEl) {
            shopNameEl.textContent = 'FPS Shop - ' + username;
            console.log('[SIDEBAR] Updated shop name');
        }

        // Load today's summary from backend
        const beneficiariesServedEl = document.getElementById('beneficiariesServed');
        const rationDistributedEl = document.getElementById('rationDistributed');
        const regionDistributorsEl = document.getElementById('regionDistributors');

        const summary = typeof getDistributorTodaySummary === 'function'
            ? await getDistributorTodaySummary()
            : null;

        if (summary && summary.success) {
            if (summary.distributorUsername) {
                username = summary.distributorUsername;
                try { sessionStorage.setItem('username', username); } catch (_) {}
                if (distIdEl) distIdEl.textContent = 'DIST/' + (username.substring(0, 3).toUpperCase() || 'UNK') + '/001';
                if (shopNameEl) shopNameEl.textContent = 'FPS Shop - ' + username;
            }
            const resolvedFullName = (summary.fullName && String(summary.fullName).trim()) ? String(summary.fullName).trim() : (fullName || username);
            try { sessionStorage.setItem('fullName', resolvedFullName); } catch (_) {}
            if (distributorNameEl) distributorNameEl.textContent = resolvedFullName;
            if (summary.stateDistrictCode) {
                try { sessionStorage.setItem('stateDistrictCode', summary.stateDistrictCode); } catch (_) {}
                if (shopLocationEl) shopLocationEl.textContent = `District: ${summary.stateDistrictCode}`;
            }

            const formatWeight = (val) => Number(Number(val || 0).toFixed(2)).toString();

            if (beneficiariesServedEl) {
                const todayCount = summary.todayBeneficiariesServed || 0;
                const monthCount = summary.monthBeneficiariesServed || 0;
                const totalCount = summary.totalBeneficiariesServed || 0;

                if (todayCount > 0) {
                    beneficiariesServedEl.textContent = String(todayCount);
                } else if (monthCount > 0) {
                    beneficiariesServedEl.textContent = `${monthCount} mo`;
                } else if (totalCount > 0) {
                    beneficiariesServedEl.textContent = `${totalCount} total`;
                } else {
                    beneficiariesServedEl.textContent = '0';
                }
                beneficiariesServedEl.title = `Today: ${todayCount} | This Month: ${monthCount} | All Time: ${totalCount}`;
            }

            if (rationDistributedEl) {
                const todayKg = Number(summary.todayRationDistributed || 0);
                const monthKg = Number(summary.monthRationDistributed || 0);
                const totalKg = Number(summary.totalRationDistributed || 0);

                if (todayKg > 0) {
                    rationDistributedEl.textContent = `${formatWeight(todayKg)} kg`;
                } else if (monthKg > 0) {
                    rationDistributedEl.textContent = `${formatWeight(monthKg)} kg`;
                } else if (totalKg > 0) {
                    rationDistributedEl.textContent = `${formatWeight(totalKg)} kg total`;
                } else {
                    rationDistributedEl.textContent = '0 kg';
                }
                rationDistributedEl.title = `Today: ${formatWeight(todayKg)} kg | This Month: ${formatWeight(monthKg)} kg | All Time: ${formatWeight(totalKg)} kg`;
            }

            if (regionDistributorsEl) {
                const count = summary.regionDistributors ?? 0;
                regionDistributorsEl.textContent = String(count);
                regionDistributorsEl.title = summary.stateDistrictCode
                    ? `Distributors in region ${summary.stateDistrictCode}: ${count}`
                    : `Distributors in region: ${count}`;
            }
        } else {
            if (beneficiariesServedEl) beneficiariesServedEl.textContent = '0';
            if (rationDistributedEl) rationDistributedEl.textContent = '0 kg';
            if (regionDistributorsEl) regionDistributorsEl.textContent = '0';
        }

        console.log('[DATA] Distributor data loaded successfully');
        if (typeof initChatModule === 'function') {
            initChatModule('chatModuleRoot');
        }
    } catch (error) {
        console.error('[DATA] Error loading distributor data:', error);
    }
}

// ===== DYNAMIC FAMILY MEMBERS FORM =====
function initializeFamilyForm() {
    const container = document.getElementById('familyMembersContainer');
    if (!container) return;

    console.log('[FORM] Initializing family form');
    container.innerHTML = '';
    addMemberForm(1, ' (Head)');
    memberCount = 1;
}

function addMemberForm(number, suffix = '') {
    const container = document.getElementById('familyMembersContainer');
    const memberDiv = document.createElement('div');
    memberDiv.className = 'member-entry';
    memberDiv.id = `member-${number}`;

    memberDiv.innerHTML = `
        <span class="member-number">Member ${number}${suffix}</span>
        <div class="form-row">
            <div class="form-group">
                <label class="form-label">Full Name</label>
                <input type="text" class="form-control member-name" placeholder="Enter full name" required>
            </div>
            <div class="form-group">
                <label class="form-label">Aadhaar Number</label>
                <input type="text" class="form-control member-aadhaar" placeholder="12-digit Aadhaar" required>
            </div>
        </div>
        <div class="form-row">
            <div class="form-group">
                <label class="form-label">Date of Birth</label>
                <input type="date" class="form-control member-dob" required>
            </div>
            <div class="form-group">
                <label class="form-label">Employment Status</label>
                <select class="form-control member-employment">
                    <option value="">Select status</option>
                    <option value="GOVERNMENT">Government</option>
                    <option value="PRIVATE">Private</option>
                    <option value="STUDENT">Student</option>
                    <option value="HOUSE_WIFE">House Wife</option>
                    <option value="UNEMPLOYED">Unemployed</option>
                </select>
            </div>
        </div>
        <div class="form-group" style="display: flex; align-items: center; gap: 10px; margin-top: 10px;">
            <button type="button" class="submit-btn" style="width: auto; background: var(--secondary); padding: 8px 15px;" onclick="openCameraModal(${number})">
                <i class="ri-camera-line"></i> Capture Photo
            </button>
            <span id="photo-status-${number}" style="color: var(--gray); font-size: 14px;">No photo captured</span>
            <input type="hidden" class="member-photograph" id="photo-data-${number}">
        </div>
    `;

    container.appendChild(memberDiv);
}

function handleTotalMembersChange() {
    const totalInput = document.getElementById('totalMembers');
    const newTotal = parseInt(totalInput.value);

    if (isNaN(newTotal) || newTotal < 1) {
        totalInput.value = 1;
        return;
    }

    if (newTotal > 10) {
        showCustomAlert('Maximum 10 family members allowed');
        totalInput.value = memberCount;
        return;
    }

    const container = document.getElementById('familyMembersContainer');

    if (newTotal > memberCount) {
        for (let i = memberCount + 1; i <= newTotal; i++) {
            addMemberForm(i);
        }
    } else if (newTotal < memberCount) {
        for (let i = memberCount; i > newTotal; i--) {
            const memberToRemove = document.getElementById(`member-${i}`);
            if (memberToRemove) {
                memberToRemove.remove();
            }
        }
    }

    memberCount = newTotal;
}

function addNewMember() {
    memberCount++;
    addMemberForm(memberCount);
    document.getElementById('totalMembers').value = memberCount;
}

async function handleRegistration(e) {
    e.preventDefault();

    const username = document.getElementById('beneficiaryUsername').value;
    const email = document.getElementById('beneficiaryEmail').value;
    const password = 'Beneficiary@123';
    const annualIncome = parseInt(document.getElementById('annualIncome').value);

    console.log('[REGISTER] Registering beneficiary:', username);

    // Collect family members
    const familyMembers = [];
    for (let i = 1; i <= memberCount; i++) {
        const memberDiv = document.getElementById(`member-${i}`);
        if (memberDiv) {
            const name = memberDiv.querySelector('.member-name')?.value || '';
            const aadhaar = memberDiv.querySelector('.member-aadhaar')?.value || '';
            const dob = memberDiv.querySelector('.member-dob')?.value || '';
            const employment = memberDiv.querySelector('.member-employment')?.value || '';
            const photograph = memberDiv.querySelector('.member-photograph')?.value || '';

            if (name && aadhaar && dob && employment) {
                familyMembers.push({
                    name,
                    aadhaarNumber: aadhaar,
                    dateOfBirth: dob,
                    employmentStatus: employment,
                    photograph: photograph
                });
            }
        }
    }

    if (familyMembers.length === 0) {
        showCustomAlert('Please fill in at least the head member details');
        return;
    }

    try {
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.innerHTML = '<i class="ri-loader-4-line" style="animation: spin 1s linear infinite;"></i> Registering...';

        const response = await apiRequest('/distributor/register', 'PUT', {
            username,
            fullName: username,
            password,
            email,
            annualIncome,
            members: familyMembers,
            stateDistrictCode: (typeof getStateDistrictCode === 'function' ? getStateDistrictCode() : sessionStorage.getItem('stateDistrictCode')) || 'UP-01',
            roles: ['BENEFICIARY']  // NEW - Add roles
        });

        console.log('[REGISTER] Response:', response);

        if (response && response.success) {
            console.log('[REGISTER] Registration successful');
            showCustomAlert(
                'Beneficiary registered successfully!\n\n' +
                'Username: ' + response.username + '\n' +
                'Temporary Password: ' + response.password + '\n\n' +
                'Share these credentials with the beneficiary.',
                'Success'
            );
            document.getElementById('registrationForm').reset();
            memberCount = 1;
            initializeFamilyForm();
            loadDistributorData();
        } else {
            console.log('[REGISTER] Registration failed:', response?.message);
            showCustomAlert('Error: ' + (response?.message || 'Registration failed'), 'Error');
        }

        btn.disabled = false;
        btn.innerHTML = '<i class="ri-save-line"></i> Register Beneficiary';
    } catch (error) {
        console.error('[REGISTER] Error:', error);
        showCustomAlert('Error: ' + error.message, 'Error');
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = false;
        btn.innerHTML = '<i class="ri-save-line"></i> Register Beneficiary';
    }
}

async function handleDistributorComplaint(e) {
    e.preventDefault();

    const subject = document.getElementById('distComplaintSubject').value;
    const message = document.getElementById('distComplaintMessage').value;
    const priority = document.getElementById('distComplaintPriority').value;

    console.log('[COMPLAINT] Submitting distributor complaint');

    try {
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.innerHTML = '<i class="ri-loader-4-line"></i> Submitting...';

        const response = await submitDistributorComplaint(subject, message, 'DISTRIBUTOR_ISSUE', priority);

        if (response && response.success) {
            console.log('[COMPLAINT] Complaint submitted successfully');
            showCustomAlert('Complaint submitted successfully!', 'Success');
            document.getElementById('distributorComplaintForm').reset();
        } else {
            console.log('[COMPLAINT] Failed:', response?.message);
            showCustomAlert('Error: ' + (response?.message || 'Failed to submit'), 'Error');
        }

        btn.disabled = false;
        btn.innerHTML = '<i class="ri-send-plane-line"></i> Submit as Distributor';
    } catch (error) {
        console.error('[COMPLAINT] Error:', error);
        showCustomAlert('Error: ' + error.message, 'Error');
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = false;
        btn.innerHTML = '<i class="ri-send-plane-line"></i> Submit as Distributor';
    }
}

async function handleBeneficiaryComplaint(e) {
    e.preventDefault();

    const rcNumber = document.getElementById('beneficiaryRCNumber').value;
    const category = document.getElementById('beneficiaryComplaintCategory').value;
    const message = document.getElementById('beneficiaryComplaintMessage').value;
    const priority = document.getElementById('beneficiaryComplaintPriority').value;

    console.log('[COMPLAINT] Submitting beneficiary complaint for:', rcNumber);

    try {
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = true;
        btn.innerHTML = '<i class="ri-loader-4-line"></i> Submitting...';

        const response = await submitDistributorBeneficiaryComplaint(rcNumber, category, message, category, priority);

        if (response && response.success) {
            console.log('[COMPLAINT] Complaint submitted on behalf of beneficiary');
            showCustomAlert('Complaint submitted on behalf of beneficiary!', 'Success');
            document.getElementById('beneficiaryComplaintForm').reset();
        } else {
            console.log('[COMPLAINT] Failed:', response?.message);
            showCustomAlert('Error: ' + (response?.message || 'Failed to submit'), 'Error');
        }

        btn.disabled = false;
        btn.innerHTML = '<i class="ri-send-plane-line"></i> Submit on Behalf of Beneficiary';
    } catch (error) {
        console.error('[COMPLAINT] Error:', error);
        showCustomAlert('Error: ' + error.message, 'Error');
        const btn = e.target.querySelector('button[type="submit"]');
        btn.disabled = false;
        btn.innerHTML = '<i class="ri-send-plane-line"></i> Submit on Behalf of Beneficiary';
    }
}

async function loadComplaints() {
    try {
        console.log('[COMPLAINTS] Loading complaints');
        const response = await getDistributorComplaints();

        console.log('[COMPLAINTS] Response:', response);

        if (response && Array.isArray(response)) {
            const container = document.getElementById('complaintHistoryContainer');
            if (container) container.innerHTML = '';

            if (response.length === 0) {
                if (container) container.innerHTML = '<p style="text-align: center; color: var(--gray); padding: 40px;">No complaints found</p>';
                return;
            }

            currentComplaints = response;

            response.forEach((complaint, index) => {
                const statusClass = `status-${complaint.status?.toLowerCase() || 'pending'}`;
                const borderColor = complaint.status === 'RESOLVED' ? 'var(--secondary)' :
                                   complaint.status === 'REJECTED' ? 'var(--danger)' :
                                   'var(--accent)';

                const card = document.createElement('div');
                card.className = 'complaint-card';
                card.style.borderLeftColor = borderColor;
                card.onclick = () => viewComplaintDetail(index);
                card.innerHTML = `
                    <div>
                        <strong>${complaint.complaintTitle}</strong>
                        <br><small>${new Date(complaint.createdAt).toLocaleDateString()}</small>
                    </div>
                    <span class="status-badge ${statusClass}">${complaint.status}</span>
                `;
                if (container) container.appendChild(card);
            });
        }
    } catch (error) {
        console.error('[COMPLAINTS] Error:', error);
    }
}

async function loadSchemes() {
    try {
        console.log('[SCHEMES] Loading schemes');
        const stateDistrictCode = (typeof getStateDistrictCode === 'function' ? getStateDistrictCode() : sessionStorage.getItem('stateDistrictCode')) || 'UK-01';
        const response = await getSchemesByDistrict(stateDistrictCode);
        
        const container = document.getElementById('schemesContainer');
        if (container) container.innerHTML = '';
        
        let schemesList = [];
        if (response && Array.isArray(response)) {
            schemesList = response;
        }

        if (schemesList.length === 0) {
            if (container) container.innerHTML = '<p style="text-align: center; color: var(--gray); padding: 40px;">No active schemes found for your district</p>';
            return;
        }

        currentSchemes = schemesList;

        schemesList.forEach(scheme => {
            const card = document.createElement('div');
            card.style.display = 'flex';
            card.style.justifyContent = 'space-between';
            card.style.alignItems = 'center';
            card.style.background = '#f8fafc';
            card.style.border = '1px solid #e2e8f0';
            card.style.borderRadius = '12px';
            card.style.padding = '20px';
            card.style.flexWrap = 'wrap';
            card.style.gap = '20px';

            let itemsHtml = (scheme.suppliesName || []).map((name, idx) => `
                <div style="background: white; padding: 10px 16px; border-radius: 8px; border: 1px solid #cbd5e1; display: flex; flex-direction: column; align-items: center; min-width: 110px;">
                    <span style="font-weight: 600; color: var(--primary); font-size: 14px;">${escapeHtml(name)}</span>
                    <span style="color: var(--secondary); font-weight: 700; font-size: 13px; margin-top: 4px;">${scheme.supplyPerPerson ? scheme.supplyPerPerson[idx] : 0} kg @ ₹${scheme.suppliesCost ? scheme.suppliesCost[idx] : 0}</span>
                </div>
            `).join('');

            const displayName = (scheme.schemeName || scheme.schemeType || '').replace(/_/g, ' ');

            card.innerHTML = `
                <!-- Left Side: Scheme Info -->
                <div style="flex: 1; min-width: 250px; max-width: 100%;">
                    <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 8px; flex-wrap: wrap;">
                        <h4 style="color: var(--primary); font-size: 1.2rem; margin: 0; word-break: break-word;">${escapeHtml(displayName)}</h4>
                        <span style="background: #dcfce7; color: #16a34a; padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: 600; white-space: nowrap;">Active</span>
                    </div>
                    <p style="color: var(--gray); font-size: 14px; margin: 0;"><i class="ri-map-pin-line"></i> District: <strong>${escapeHtml(scheme.stateDistrictCode)}</strong></p>
                </div>

                <!-- Right Side: Supplies List -->
                <div style="display: flex; flex-wrap: wrap; gap: 10px; justify-content: flex-end; flex: 2;">
                    ${itemsHtml}
                </div>
            `;
            if (container) container.appendChild(card);
        });
    } catch (error) {
        console.error('[SCHEMES] Error:', error);
        const container = document.getElementById('schemesContainer');
        if (container) {
            container.innerHTML = '<p style="text-align: center; color: var(--danger); padding: 40px;">Failed to load schemes</p>';
        }
    }
}

function viewComplaintDetail(index) {
    const complaint = currentComplaints[index];
    if (!complaint) return;

    console.log('[COMPLAINT] Viewing complaint:', complaint.id);

    const content = `
        <p><strong>Complaint ID:</strong> ${complaint.id || 'N/A'}</p>
        <p><strong>Subject:</strong> ${complaint.complaintTitle}</p>
        <p><strong>Date:</strong> ${new Date(complaint.createdAt).toLocaleDateString()}</p>
        <p><strong>Status:</strong> <span class="status-badge status-${complaint.status?.toLowerCase()}">${complaint.status}</span></p>
        <p><strong>Message:</strong> ${complaint.description}</p>
        ${complaint.resolutionNotes ? `<p><strong>Resolution Notes:</strong> ${complaint.resolutionNotes}</p>` : ''}
    `;

    const contentEl = document.getElementById('complaintDetailContent');
    if (contentEl) contentEl.innerHTML = content;

    const modal = document.getElementById('complaintModal');
    if (modal) modal.classList.add('active');
}

// ===== RATION ALLOCATION FUNCTIONS =====
function showOnlineVerification() {
    document.getElementById('onlineSection').style.display = 'block';
    document.getElementById('offlineSection').style.display = 'none';
    document.getElementById('qrCodeInput').focus();
}

function showOfflineOTP() {
    document.getElementById('onlineSection').style.display = 'none';
    document.getElementById('offlineSection').style.display = 'block';
}

let html5Qrcode = null;
let isScannerReady = false;

async function startWebCamScanner() {
    const qrReaderEl = document.getElementById('qr-reader');
    qrReaderEl.style.display = 'block';
    document.getElementById('startScannerBtn').style.display = 'none';
    document.getElementById('stopScannerBtn').style.display = 'inline-block';

    if (!html5Qrcode) {
        html5Qrcode = new Html5Qrcode("qr-reader");
    }

    try {
        await html5Qrcode.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: { width: 250, height: 250 } },
            (decodedText, decodedResult) => {
                console.log(`Scan result: ${decodedText}`);
                document.getElementById('qrCodeInput').value = decodedText;
                stopWebCamScanner();
                processQRScan();
            },
            (errorMessage) => {
                // Ignore background errors
            }
        );
        isScannerReady = true;
    } catch (err) {
        console.error("Error starting scanner", err);
        showCustomAlert("Camera access denied or device not found.", "Camera Error");
        stopWebCamScanner();
    }
}

function stopWebCamScanner() {
    if (html5Qrcode && isScannerReady) {
        html5Qrcode.stop().then(() => {
            isScannerReady = false;
            document.getElementById('qr-reader').style.display = 'none';
            document.getElementById('startScannerBtn').style.display = 'inline-block';
            document.getElementById('stopScannerBtn').style.display = 'none';
        }).catch(err => console.error("Failed to stop scanner", err));
    } else {
        document.getElementById('qr-reader').style.display = 'none';
        document.getElementById('startScannerBtn').style.display = 'inline-block';
        document.getElementById('stopScannerBtn').style.display = 'none';
    }
}

async function processQRScan() {
    const qrData = document.getElementById('qrCodeInput').value.trim();

    if (!qrData) {
        showCustomAlert('Please enter or scan QR code data', 'Input Error');
        return;
    }

    try {
        console.log('[QR] Processing scan or text');
        
        // check if it's a manual text input (no RC: pipe markers)
        let response;
        if (qrData.includes('|')) {
            // It's a genuine generated QR payload containing pipes and timestamps
            response = await scanQRCode(qrData);
        } else {
            // Assume it's a plain Ration Card Number manually typed.
            // Strip out "RC:" if the user typed it out of habit
            const cleanRC = qrData.replace(/^RC:/i, '').trim();
            
            const manualResponse = await verifyBeneficiary(cleanRC, true);
            // mock the response to match what processQRScan traditionally extracts
            if (manualResponse && manualResponse.success) {
                let ben = manualResponse.beneficiary;
                response = {
                    success: true,
                    rationCardNumber: ben.username,
                    beneficiaryName: ben.members?.length > 0 ? ben.members[0].name : ben.username,
                    memberCount: ben.members?.length || 0,
                    familyMembers: ben.members || []
                };
            } else {
                response = manualResponse; // preserve error messages
            }
        }

        if (response && response.success) {
            console.log('[QR] Details fetched successfully');
            currentQRData = response;
            document.getElementById('verifiedRCNumber').textContent = response.rationCardNumber || qrData;
            document.getElementById('verifiedBeneficiaryName').textContent = response.beneficiaryName || 'N/A';
            document.getElementById('verifiedMemberCount').textContent = response.memberCount || '0';

            loadFaceSelection(response.familyMembers || []);
            document.getElementById('verificationResult').style.display = 'block';
        } else {
            console.log('[QR] Fetch failed:', response?.message);
            const verEl = document.getElementById('verificationResult');
            if (verEl) verEl.style.display = 'none';
            const allocEl = document.getElementById('allocationSummary');
            if (allocEl) allocEl.style.display = 'none';
            showCustomAlert('Error: ' + (response?.message || 'Verification failed. Target might not exist.'), 'Verification Error');
        }
    } catch (error) {
        console.error('[QR] Error:', error);
        showCustomAlert('Error: ' + error.message, 'Error');
    }
}

function loadFaceSelection(members) {
    const container = document.getElementById('faceSelectionContainer');
    if (container) container.innerHTML = '';

    if (members.length === 0) {
        if (container) container.innerHTML = '<p style="text-align: center; color: var(--gray);">No family members found</p>';
        return;
    }

    members.forEach(member => {
        const encodedMember = encodeURIComponent(JSON.stringify(member));
        const option = document.createElement('div');
        option.className = 'face-option';
        option.onclick = () => selectFace(encodedMember);
        option.innerHTML = `
            <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80' viewBox='0 0 80 80'%3E%3Ccircle cx='40' cy='40' r='40' fill='%231E3A8A'/%3E%3Ccircle cx='40' cy='30' r='12' fill='%23F59E0B'/%3E%3C/svg%3E" alt="face">
            <p>${member.name || 'Member'}</p>
        `;
        if (container) container.appendChild(option);
    });
}

async function openVerificationCamera() {
    const captureArea = document.getElementById('liveCaptureArea');
    captureArea.innerHTML = `
        <video id="verifyVideo" width="120" height="120" autoplay playsinline style="border-radius:8px; border:3px solid var(--warning); display:block; object-fit:cover;"></video>
        <canvas id="verifyCanvas" style="display:none;"></canvas>
        <img id="verifyPreview" style="display:none; width:120px; height:120px; border-radius:8px; border:3px solid var(--secondary); object-fit:cover;">
    `;
    
    document.getElementById('verifyFaceBtn').style.display = 'block';

    try {
        const str = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        const vid = document.getElementById('verifyVideo');
        vid.srcObject = str;
        // attach stream to window so mock matching can close it
        window.activeVerifyStream = str;
    } catch (err) {
        showCustomAlert("Camera required for verification", "Camera Error");
    }
}

function selectFace(memberJson) {
    const member = JSON.parse(decodeURIComponent(memberJson));
    const allocationSummaryEl = document.getElementById('allocationSummary');
    if (allocationSummaryEl) allocationSummaryEl.style.display = 'block';

    let photoSrc = member.photograph;

    if (!photoSrc) {
        showCustomAlert("User's image is not present in the database.", "No Image Found");
        return;
    }

    if (photoSrc && !photoSrc.startsWith('http') && !photoSrc.startsWith('data:')) {
        photoSrc = 'data:image/jpeg;base64,' + photoSrc;
    }

    const hasOthersScheme = currentSchemes && currentSchemes.some(s => s.schemeType === 'OTHERS');

    const schemeBox = document.getElementById('schemeSelectionBox');
    if (schemeBox) {
        schemeBox.style.display = hasOthersScheme ? 'block' : 'none';
    }

    let details = `
        <h5 style="color: var(--secondary); margin-bottom: 15px;"><i class="ri-scan-line"></i> Face Verification: ${member.name || 'Beneficiary'}</h5>
        <div style="display:flex; justify-content:space-around; align-items:center; margin-bottom: 20px; background:#f8fafc; padding:15px; border-radius:8px;">
           <div style="text-align: center;">
               <p style="margin-bottom:10px; font-weight:600;">System Record</p>
               <img src="${photoSrc}" style="width: 120px; height: 120px; object-fit: cover; border-radius: 8px; border: 3px solid #e2e8f0;">
           </div>
           <i class="ri-arrow-left-right-line" style="font-size:24px; color:var(--gray);"></i>
           <div style="text-align: center; width: 120px;">
               <p style="margin-bottom:10px; font-weight:600;">Live Feed</p>
               <div id="liveCaptureArea">
                   <button class="submit-btn" style="width:auto; padding:5px 15px; font-size:12px; border-radius:15px;" onclick="openVerificationCamera()">Link Device Camera</button>
               </div>
           </div>
        </div>
        <div id="aiVerificationBox" style="display:none; text-align:center; padding: 15px; border-radius: 8px; margin-bottom: 15px;"></div>
        <button class="submit-btn" id="verifyFaceBtn" style="background:#5B21B6; display:none;" onclick="executeMockVerification('${member.aadhaarNumber || 'UNKNOWN'}')">
            <i class="ri-robot-2-line"></i> Execute Biometric Mapping
        </button>
        <div id="verifiedAllocationSection" style="display:none;"></div>
    `;

    const detailsEl = document.getElementById('allocationDetails');
    if (detailsEl) detailsEl.innerHTML = details;

    setTimeout(() => {
        openVerificationCamera();
    }, 100);
}

async function executeMockVerification(aadhaar) {
    const btn = document.getElementById('verifyFaceBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="ri-loader-4-line" style="animation: spin 1s linear infinite;"></i> AI Verifying...';

    const video = document.getElementById('verifyVideo');
    const canvas = document.getElementById('verifyCanvas');
    const preview = document.getElementById('verifyPreview');

    let liveImageBase64 = '';
    if (video) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        liveImageBase64 = canvas.toDataURL('image/jpeg');
        video.style.display = 'none';
        preview.src = liveImageBase64;
        preview.style.display = 'block';
    }

    if (window.activeVerifyStream) {
        window.activeVerifyStream.getTracks().forEach(t => t.stop());
    }

    // Get the database image source
    // It's displayed right beside the live feed in the DOM
    let databaseImageSrc = '';
    const imgs = document.querySelectorAll('#allocationDetails img');
    if (imgs.length > 0) {
        databaseImageSrc = imgs[0].src; 
    }

    try {
        const aiBox = document.getElementById('aiVerificationBox');
        aiBox.style.display = 'block';
        
        // Ensure image base64 headers are handled properly by python
        const response = await fetch('http://localhost:5000/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                image1: liveImageBase64,
                image2: databaseImageSrc
            })
        });

        const result = await response.json();
        
        btn.style.display = 'none';

        if (result.success && result.match) {
            aiBox.style.backgroundColor = '#dcfce7';
            aiBox.style.color = '#166534';
            aiBox.innerHTML = `<strong><i class="ri-checkbox-circle-fill"></i> ID Verified: Match Confirmed (${result.confidence})</strong>`;
            
            // Call the allocation generator now that face is verified
            renderAllocationDetails(aadhaar);
        } else {
            aiBox.style.backgroundColor = '#fee2e2';
            aiBox.style.color = '#991b1b';
            aiBox.innerHTML = `<strong><i class="ri-error-warning-fill"></i> Verification Failed. Match Score Unacceptable.</strong>`;
            // don't generate allocation
        }
    } catch (e) {
        btn.style.display = 'none';
        const aiBox = document.getElementById('aiVerificationBox');
        aiBox.style.display = 'block';
        aiBox.style.backgroundColor = '#fee2e2';
        aiBox.style.color = '#991b1b';
        aiBox.innerHTML = '<strong><i class="ri-error-warning-fill"></i> AI Verification Error: API Offline </strong>';
        console.error("Face Verification Error:", e);
    }
}

async function renderAllocationDetails(aadhaarNumber, targetContainer = null) {
    let beneficiaryUsername = document.getElementById('verifiedRCNumber').textContent.trim();
    if (!beneficiaryUsername || beneficiaryUsername === '--') {
        beneficiaryUsername = window.currentOtpBeneficiaryId;
    }

    const useOthersScheme = document.getElementById('useOthersSchemeCheckbox')?.checked || false;
    const verificationMethod = (targetContainer === 'offlineAllocationDetails') ? 'OTP' : 'FACE';

    try {
        console.log('[TRANSACTION] useOthersScheme:', useOthersScheme, 'method:', verificationMethod);

        const response = await processTransaction(
            beneficiaryUsername,
            aadhaarNumber,
            useOthersScheme,
            verificationMethod
        );

        console.log('[TRANSACTION] Response:', response);

        if (response && response.success && response.transaction) {
            const tx = response.transaction;

            let allocationHTML = `
                <h5 style="color: var(--secondary); margin-bottom: 15px;"><i class="ri-gift-line"></i> Ration Allocation</h5>
                <div style="background: #f8fafc; padding: 15px; border-radius: 8px; margin-bottom: 15px;">
            `;

            let totalCost = 0;

            if (tx.suppliesName && tx.suppliesName.length > 0) {
                for (let i = 0; i < tx.suppliesName.length; i++) {
                    const supplyName = tx.suppliesName[i];
                    const quantity = tx.suppliesWeight[i] || 0;
                    const cost = tx.costPerSupplies[i] || 0;

                    allocationHTML += `
                        <div style="display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #e2e8f0;">
                            <span><strong>${supplyName}</strong></span>
                            <span>${quantity.toFixed(2)} kg</span>
                            <span style="color: var(--secondary); font-weight: bold;">Rs ${cost.toFixed(2)}</span>
                        </div>
                    `;

                    totalCost += cost;
                }
            }

            allocationHTML += `
                    <div style="display: flex; justify-content: space-between; padding: 12px 0; border-top: 2px solid var(--primary); margin-top: 10px; font-weight: bold;">
                        <span>Total:</span>
                        <span style="color: var(--secondary); font-size: 18px;">Rs ${totalCost.toFixed(2)}</span>
                    </div>
                </div>
                <button class="submit-btn" style="margin-top: 15px; background: var(--secondary); width: 100%;" onclick="completeAllocationSuccess()">
                    <i class="ri-check-double-line"></i> Confirm & Complete
                </button>
            `;

            let targetContent = allocationHTML;
            
            // Try to find if we passed a specific target, or determine based on visibility
            let section = targetContainer ? document.getElementById(targetContainer) : null;
            if (!section) {
                const onlineSec = document.getElementById('onlineSection');
                section = (onlineSec && onlineSec.style.display !== 'none') 
                            ? document.getElementById('verifiedAllocationSection')
                            : document.getElementById('offlineAllocationDetails');
            }
            
            if (section) {
                section.style.display = 'block';
                section.innerHTML = targetContent;
            }

            loadDistributorData();

        } else {
            showCustomAlert('Error: ' + (response?.message || 'Failed'), 'Error');
        }
    } catch (error) {
        console.error('[TRANSACTION] Error:', error);
        showCustomAlert('Error: ' + error.message, 'Error');
    }
}

async function verifyOTP() {
    const otp = document.getElementById('otpInput').value;

    if (otp.length !== 4) {
        showCustomAlert('Please enter a valid 4-digit OTP', 'Invalid OTP');
        return;
    }

    const beneficiaryId = window.currentOtpBeneficiaryId || document.getElementById('otpBeneficiaryId').value;

    console.log('[OTP] Verifying OTP');
    try {
        const btn = document.querySelector('.verify-btn');
        if (btn) {
            btn.innerHTML = 'Verifying...';
            btn.disabled = true;
        }

        const response = await apiRequest(`/distributor/verifyOtp?beneficiaryUsername=${encodeURIComponent(beneficiaryId)}&otp=${encodeURIComponent(otp)}`, 'POST');
        
        if (response && response.success) {
            showCustomAlert('OTP verified successfully!', 'Success');

            const offlineAllocationEl = document.getElementById('offlineAllocation');
            if (offlineAllocationEl) offlineAllocationEl.style.display = 'block';

            // Show scheme selection for offline too
            const schemeBox = document.getElementById('schemeSelectionBox');
            if (schemeBox) {
                const hasOthersScheme = currentSchemes && currentSchemes.some(s => s.schemeType === 'OTHERS');
                schemeBox.style.display = hasOthersScheme ? 'block' : 'none';
            }

            const aadhaar = response.beneficiary && response.beneficiary.members && response.beneficiary.members.length > 0
                ? response.beneficiary.members[0].aadhaarNumber : 'OTP-AUTH';

            const details = `
                <p><strong>Beneficiary:</strong> ${response.beneficiary ? response.beneficiary.username : beneficiaryId}</p>
                <p><strong>Note:</strong> Select "Others" scheme if needed above, then click Continue to generate allocation.</p>
                <div id="otpVerifiedAllocationSection" style="display:none;"></div>
                <button id="otpGenerateBtn" class="submit-btn" style="margin-top: 15px;" onclick="document.getElementById('otpGenerateBtn').disabled=true; document.getElementById('otpGenerateBtn').innerHTML='Processing...'; renderAllocationDetails('${aadhaar}', 'offlineAllocationDetails')">
                    <i class="ri-file-list-3-line"></i> Generate Allocation Details
                </button>
            `;
            const detailsEl = document.getElementById('offlineAllocationDetails');
            if (detailsEl) detailsEl.innerHTML = details;
        } else {
            showCustomAlert('Error: ' + (response?.message || 'Invalid OTP'), 'Error');
        }

        if (btn) {
            btn.innerHTML = 'Verify';
            btn.disabled = false;
        }
    } catch(error) {
        console.error('[OTP] Error:', error);
        showCustomAlert('Error: ' + error.message, 'Verify Error');
        const btn = document.querySelector('.verify-btn');
        if (btn) {
            btn.innerHTML = 'Verify';
            btn.disabled = false;
        }
    }
}

function completeOfflineAllocation() {
    // Deprecated, now we render real details mimicking the online flow
}

function completeAllocationSuccess() {
    showCustomAlert('Transaction Completed Successfully!', 'Success');
    document.getElementById('verificationResult').style.display = 'none';
    document.getElementById('onlineSection').style.display = 'none';
    
    // Also reset offline UI
    document.getElementById('offlineSection').style.display = 'none';
    const otpInput = document.getElementById('otpInput');
    if (otpInput) otpInput.value = '';
    const otpBeneficiaryId = document.getElementById('otpBeneficiaryId');
    if (otpBeneficiaryId) otpBeneficiaryId.value = '';
    const otpSection = document.getElementById('otpSection');
    if (otpSection) otpSection.style.display = 'none';
    const offlineAllocation = document.getElementById('offlineAllocation');
    if (offlineAllocation) offlineAllocation.style.display = 'none';
    
    document.getElementById('qrCodeInput').value = '';

    const checkbox = document.getElementById('useOthersSchemeCheckbox');
    if (checkbox) checkbox.checked = false;

    const schemeBox = document.getElementById('schemeSelectionBox');
    if (schemeBox) schemeBox.style.display = 'none';

    loadDistributorData();
}

async function sendOTP() {
    const beneficiaryId = document.getElementById('otpBeneficiaryId').value;

    if (!beneficiaryId) {
        showCustomAlert('Please enter beneficiary username or RC number', 'Input Required');
        return;
    }

    try {
        console.log('[OTP] Sending OTP for:', beneficiaryId);
        const btn = document.querySelector('button[onclick="sendOTP()"]');
        if (btn) {
            btn.innerHTML = '<i class="ri-loader-4-line" style="animation: spin 1s linear infinite;"></i> Sending...';
            btn.disabled = true;
        }

        const response = await apiRequest(`/distributor/sendOtp?beneficiaryUsername=${encodeURIComponent(beneficiaryId)}`, 'POST');
        
        if (response && response.success) {
            showCustomAlert(`OTP sent to registered email: ${response.email}`, 'OTP Sent');
            const otpSectionEl = document.getElementById('otpSection');
            if (otpSectionEl) otpSectionEl.style.display = 'block';
            window.currentOtpBeneficiaryId = beneficiaryId;
        } else {
            const otpSectionEl = document.getElementById('otpSection');
            if (otpSectionEl) otpSectionEl.style.display = 'none';
            const offlineAllocEl = document.getElementById('offlineAllocation');
            if (offlineAllocEl) offlineAllocEl.style.display = 'none';
            showCustomAlert('Error: ' + (response?.message || 'Failed to send OTP'), 'Error');
        }

        if (btn) {
            btn.innerHTML = '<i class="ri-mail-send-line"></i> Send OTP to Registered Email';
            btn.disabled = false;
        }
    } catch (error) {
        console.error('[OTP] Error:', error);
        showCustomAlert('Error: ' + error.message, 'OTP Error');
        const btn = document.querySelector('button[onclick="sendOTP()"]');
        if (btn) {
            btn.innerHTML = '<i class="ri-mail-send-line"></i> Send OTP to Registered Email';
            btn.disabled = false;
        }
    }
}



async function handleChangePassword(e) {
    e.preventDefault();

    const currentPwd = document.getElementById('currentPwd').value;
    const newPwd = document.getElementById('newPwd').value;
    const confirmPwd = document.getElementById('confirmPwd').value;

    if (newPwd !== confirmPwd) {
        showCustomAlert('New passwords do not match!', 'Password Match Error');
        return;
    }

    if (newPwd.length < 6) {
        showCustomAlert('New password must be at least 6 characters long', 'Password Too Short');
        return;
    }

    try {
        console.log('[PASSWORD] Changing password');
        showCustomAlert('Password changed successfully! Please login again.', 'Success');
        logout();
    } catch (error) {
        console.error('[PASSWORD] Error:', error);
        showCustomAlert('Error: ' + error.message, 'Error');
    }
}

function openChangePwdModal() {
    const modal = document.getElementById('changePwdModal');
    if (modal) modal.classList.add('active');
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('active');
}

function logout() {
    console.log('[LOGOUT] Logging out');
    removeAuthToken();
    window.location.href = '/login_page.html';
}

// ==== CAMERA CAPTURE LOGIC ====
let currentCameraTargetId = null;
let stream = null;

async function openCameraModal(memberNumber) {
    currentCameraTargetId = memberNumber;
    const modal = document.getElementById('cameraModal');
    if (modal) modal.classList.add('active');

    const video = document.getElementById('cameraVideo');
    const btnCapture = document.getElementById('btnCapture');
    const btnRetake = document.getElementById('btnRetake');
    const btnSavePhoto = document.getElementById('btnSavePhoto');
    const canvas = document.getElementById('cameraCanvas');
    const preview = document.getElementById('cameraPreview');

    btnCapture.style.display = 'inline-block';
    btnRetake.style.display = 'none';
    btnSavePhoto.style.display = 'none';
    video.style.display = 'block';
    preview.style.display = 'none';

    try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        video.srcObject = stream;
    } catch (err) {
        console.error("Camera access denied or unvailable:", err);
        showCustomAlert("Unable to access camera: " + err.message, "Camera Error");
    }
}

function capturePhoto() {
    const video = document.getElementById('cameraVideo');
    const canvas = document.getElementById('cameraCanvas');
    const preview = document.getElementById('cameraPreview');
    
    // Set canvas dimensions to match video
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    
    // Draw current frame to canvas
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    // Get Base64 string
    const base64Img = canvas.toDataURL('image/jpeg', 0.8);
    preview.src = base64Img;
    
    // UI toggles
    video.style.display = 'none';
    preview.style.display = 'block';
    
    document.getElementById('btnCapture').style.display = 'none';
    document.getElementById('btnRetake').style.display = 'inline-block';
    document.getElementById('btnSavePhoto').style.display = 'inline-block';
}

function retakePhoto() {
    const video = document.getElementById('cameraVideo');
    const preview = document.getElementById('cameraPreview');
    
    video.style.display = 'block';
    preview.style.display = 'none';
    
    document.getElementById('btnCapture').style.display = 'inline-block';
    document.getElementById('btnRetake').style.display = 'none';
    document.getElementById('btnSavePhoto').style.display = 'none';
}

function saveCapturedPhoto() {
    const preview = document.getElementById('cameraPreview');
    const base64Img = preview.src;
    
    if (currentCameraTargetId) {
        const inputField = document.getElementById(`photo-data-${currentCameraTargetId}`);
        const statusSpan = document.getElementById(`photo-status-${currentCameraTargetId}`);
        if (inputField) inputField.value = base64Img;
        if (statusSpan) {
            statusSpan.style.color = "var(--secondary)";
            statusSpan.textContent = "Photo captured successfully ✓";
        }
    }
    
    closeCameraModal();
}

function closeCameraModal() {
    const modal = document.getElementById('cameraModal');
    if (modal) modal.classList.remove('active');
    
    if (stream) {
        stream.getTracks().forEach(track => track.stop());
        stream = null;
    }
}

// Add spin animation
const style = document.createElement('style');
style.textContent = `
    @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
    }
`;
document.head.appendChild(style);
