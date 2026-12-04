/* ==========================================================================
   BUILDFLOW — AUTHENTICATION & SESSION CONTROLLER
   Handles Login, Signup, Demo Role Switching, Password Visibility,
   Form Validation, and LocalStorage/sessionStorage Persistence.
   ========================================================================== */

(function (global) {
    'use strict';

    const SESSION_KEY = global.BuildFlowStore.KEYS.SESSION;

    /* ------------------------------------------------------------------------
       TOAST NOTIFICATION UTILITY
       ------------------------------------------------------------------------ */
    function showToast(title, message, variant = 'forest') {
        let container = document.getElementById('bf-toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'bf-toast-container';
            container.className = 'toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `toast toast--${variant}`;
        toast.innerHTML = `
      <div>
        <div class="toast__title">${escapeHtml(title)}</div>
        <div class="toast__msg">${escapeHtml(message)}</div>
      </div>
    `;
        container.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 200ms ease';
            setTimeout(() => toast.remove(), 220);
        }, 3600);
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /* ------------------------------------------------------------------------
       SESSION MANAGEMENT
       ------------------------------------------------------------------------ */
    function getCurrentUser() {
        const users = global.BuildFlowStore.getUsers();
        const raws = [sessionStorage.getItem(SESSION_KEY), localStorage.getItem(SESSION_KEY)];

        for (const raw of raws) {
            if (!raw) continue;
            try {
                const session = JSON.parse(raw);
                const user = users.find((u) => u.id === session.userId);
                if (user) return user;
            } catch {
                // Remove malformed session data below.
            }
        }

        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_KEY);
        return null;
    }

    function setSession(user, rememberMe = true) {
        const payload = JSON.stringify({
            userId: user.id,
            email: user.email,
            role: user.role,
            loginAt: new Date().toISOString()
        });
        if (rememberMe) {
            localStorage.setItem(SESSION_KEY, payload);
            sessionStorage.removeItem(SESSION_KEY);
        } else {
            sessionStorage.setItem(SESSION_KEY, payload);
            localStorage.removeItem(SESSION_KEY);
        }
    }

    function logout(redirect = true) {
        const user = getCurrentUser();
        if (user) {
            global.BuildFlowStore.appendAuditLog({
                user: user.name,
                role: user.role,
                action: 'User Logout',
                resource: 'Session Gateway',
                permissionChecked: 'authentication',
                decision: 'ALLOW',
                explanation: 'User manually terminated active browser session.'
            });
        }
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
        if (redirect) {
            window.location.href = 'login.html';
        }
    }

    function authenticate(email, password, rememberMe = true) {
        const normalizedEmail = String(email).trim().toLowerCase();
        const users = global.BuildFlowStore.getUsers();
        const matched = users.find((u) => String(u.email || '').toLowerCase() === normalizedEmail);

        if (!matched || matched.password !== password) {
            global.BuildFlowStore.appendAuditLog({
                user: matched ? matched.name : normalizedEmail || 'Unknown',
                role: matched ? matched.role : 'Unauthenticated',
                action: 'Login Attempt',
                resource: 'Authentication Portal',
                permissionChecked: 'authentication',
                decision: 'DENY',
                explanation: 'Invalid email address or password supplied.'
            });
            return { ok: false, error: 'Invalid email or password. Use a demo role card or check your credentials.' };
        }

        if (matched.status !== 'Active') {
            return { ok: false, error: 'This account is currently suspended. Contact the workspace Owner.' };
        }

        setSession(matched, rememberMe);
        global.BuildFlowStore.appendAuditLog({
            user: matched.name,
            role: matched.role,
            action: 'User Login',
            resource: 'Authentication Portal',
            permissionChecked: 'authentication',
            decision: 'ALLOW',
            explanation: `Authenticated successfully as ${matched.role} (${matched.email}).`
        });

        return { ok: true, user: matched };
    }

    /* ------------------------------------------------------------------------
       PUBLIC SIGNUP (STRICTLY NON-PRIVILEGED WORKER ROLE ONLY)
       ------------------------------------------------------------------------ */
    function registerUser({ name, email, department, password }) {
        const cleanName = String(name).trim();
        const cleanEmail = String(email).trim().toLowerCase();
        const cleanDept = String(department).trim() || 'Field Crew';
        const cleanPassword = String(password);

        if (cleanName.length < 2) {
            return { ok: false, error: 'Enter your full name (minimum 2 characters).' };
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            return { ok: false, error: 'Enter a valid email address.' };
        }
        if (cleanPassword.length < 8) {
            return { ok: false, error: 'Password must be at least 8 characters long.' };
        }

        const users = global.BuildFlowStore.getUsers();
        if (users.some((u) => String(u.email || '').toLowerCase() === cleanEmail)) {
            return { ok: false, error: 'An account with this email already exists.' };
        }

        const numericIds = users
            .map((u) => /^USR-(\d+)$/.exec(String(u.id || '')))
            .filter(Boolean)
            .map((match) => Number(match[1]));
        const nextId = numericIds.length ? Math.max(...numericIds) + 1 : 1;

        const initials = cleanName
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() || '')
            .join('') || 'BF';

        // Security Guardrail: Public signup NEVER grants administrative/approval roles.
        const newUser = {
            id: `USR-${String(nextId).padStart(3, '0')}`,
            name: cleanName,
            email: cleanEmail,
            password: cleanPassword,
            role: 'Worker',
            department: cleanDept,
            phone: 'Not provided',
            status: 'Active',
            joinedAt: new Date().toISOString().split('T')[0],
            avatarInitials: initials
        };

        users.push(newUser);
        const saved = global.BuildFlowStore.saveUsers(users);
        if (!saved.ok) {
            return { ok: false, error: saved.error };
        }

        global.BuildFlowStore.appendAuditLog({
            user: newUser.name,
            role: 'Worker',
            action: 'Self-Service Account Registration',
            resource: `User ${newUser.id}`,
            permissionChecked: 'public_signup',
            decision: 'ALLOW',
            explanation: 'Public signup created standard non-privileged Worker account. Role elevation requires Owner or Project Manager approval.'
        });

        setSession(newUser, true);
        return { ok: true, user: newUser };
    }

    /* ------------------------------------------------------------------------
       SHARED FORM HELPERS (PASSWORD TOGGLE & STRENGTH METER)
       ------------------------------------------------------------------------ */
    function bindPasswordToggles() {
        document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.getAttribute('data-toggle-password');
                const input = document.getElementById(targetId);
                if (!input) return;
                const isPassword = input.type === 'password';
                input.type = isPassword ? 'text' : 'password';
                btn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
                btn.innerHTML = isPassword
                    ? '<i data-lucide="eye-off"></i>'
                    : '<i data-lucide="eye"></i>';
                if (global.lucide) global.lucide.createIcons();
            });
        });
    }

    function evaluatePasswordStrength(pwd) {
        let score = 0;
        if (pwd.length >= 8) score++;
        if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
        if (/\d/.test(pwd)) score++;
        if (/[^A-Za-z0-9]/.test(pwd)) score++;
        return score; // 0..4
    }

    function setFieldError(inputEl, errorEl, message) {
        if (message) {
            inputEl.classList.add('is-invalid');
            if (errorEl) {
                errorEl.textContent = message;
                errorEl.classList.add('visible');
            }
        } else {
            inputEl.classList.remove('is-invalid');
            if (errorEl) {
                errorEl.textContent = '';
                errorEl.classList.remove('visible');
            }
        }
    }

    /* ------------------------------------------------------------------------
       PAGE INITIALIZERS (LOGIN & SIGNUP)
       ------------------------------------------------------------------------ */
    function initLoginPage() {
        const form = document.getElementById('loginForm');
        if (!form) return;

        const emailInput = document.getElementById('loginEmail');
        const passwordInput = document.getElementById('loginPassword');
        const rememberInput = document.getElementById('rememberMe');
        const emailErr = document.getElementById('loginEmailError');
        const passErr = document.getElementById('loginPasswordError');
        const banner = document.getElementById('authErrorBanner');
        const demoGrid = document.getElementById('demoRoleGrid');

        // Render 6 interactive demo account buttons
        if (demoGrid) {
            const demoUsers = global.BuildFlowStore.getUsers().slice(0, 6);
            demoGrid.innerHTML = demoUsers.map((u) => `
        <button type="button" class="demo-role-btn" data-demo-email="${escapeHtml(u.email)}" data-demo-pass="${escapeHtml(u.password)}">
          <span class="demo-role-btn__role">${escapeHtml(u.role)}</span>
          <span class="demo-role-btn__email">${escapeHtml(u.email)}</span>
        </button>
      `).join('');

            demoGrid.querySelectorAll('.demo-role-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    emailInput.value = btn.getAttribute('data-demo-email');
                    passwordInput.value = btn.getAttribute('data-demo-pass');
                    setFieldError(emailInput, emailErr, '');
                    setFieldError(passwordInput, passErr, '');
                    if (banner) banner.style.display = 'none';
                    showToast('Demo Credentials Loaded', `Ready to sign in as ${btn.querySelector('.demo-role-btn__role').textContent}.`, 'forest');
                });
            });
        }

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            let valid = true;
            const email = emailInput.value.trim();
            const password = passwordInput.value;

            if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                setFieldError(emailInput, emailErr, 'Enter a valid corporate or demo email address.');
                valid = false;
            } else {
                setFieldError(emailInput, emailErr, '');
            }

            if (!password) {
                setFieldError(passwordInput, passErr, 'Password is required.');
                valid = false;
            } else {
                setFieldError(passwordInput, passErr, '');
            }

            if (!valid) return;

            const result = authenticate(email, password, rememberInput ? rememberInput.checked : true);
            if (!result.ok) {
                if (banner) {
                    banner.querySelector('span').textContent = result.error;
                    banner.style.display = 'flex';
                }
                return;
            }

            if (banner) banner.style.display = 'none';
            showToast('Authentication Verified', `Welcome back, ${result.user.name} (${result.user.role}). Redirecting...`, 'success');
            setTimeout(() => {
                window.location.href = 'dashboard.html';
            }, 650);
        });
    }

    function initSignupPage() {
        const form = document.getElementById('signupForm');
        if (!form) return;

        const nameInput = document.getElementById('signupName');
        const emailInput = document.getElementById('signupEmail');
        const deptInput = document.getElementById('signupDepartment');
        const passInput = document.getElementById('signupPassword');
        const confirmInput = document.getElementById('signupConfirmPassword');

        const nameErr = document.getElementById('signupNameError');
        const emailErr = document.getElementById('signupEmailError');
        const passErr = document.getElementById('signupPasswordError');
        const confirmErr = document.getElementById('signupConfirmError');
        const banner = document.getElementById('signupErrorBanner');

        const bars = document.querySelectorAll('.strength-bar');
        const strengthLabel = document.getElementById('strengthLabel');

        if (passInput && bars.length) {
            passInput.addEventListener('input', () => {
                const score = evaluatePasswordStrength(passInput.value);
                const labels = ['Enter a password', 'Weak — add numbers & symbols', 'Fair — add uppercase letters', 'Good strength', 'Strong security'];
                const classes = ['', 'weak', 'fair', 'good', 'strong'];

                bars.forEach((bar, i) => {
                    bar.className = 'strength-bar';
                    if (i < score) bar.classList.add(classes[score]);
                });
                if (strengthLabel) strengthLabel.textContent = labels[score];
            });
        }

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            let valid = true;

            if (nameInput.value.trim().length < 2) {
                setFieldError(nameInput, nameErr, 'Enter your full name (minimum 2 characters).');
                valid = false;
            } else {
                setFieldError(nameInput, nameErr, '');
            }

            const emailVal = emailInput.value.trim();
            if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
                setFieldError(emailInput, emailErr, 'Enter a valid email address.');
                valid = false;
            } else {
                setFieldError(emailInput, emailErr, '');
            }

            if (passInput.value.length < 8) {
                setFieldError(passInput, passErr, 'Password must be at least 8 characters long.');
                valid = false;
            } else {
                setFieldError(passInput, passErr, '');
            }

            if (confirmInput.value !== passInput.value) {
                setFieldError(confirmInput, confirmErr, 'Passwords do not match.');
                valid = false;
            } else {
                setFieldError(confirmInput, confirmErr, '');
            }

            if (!valid) return;

            const result = registerUser({
                name: nameInput.value,
                email: emailVal,
                department: deptInput.value,
                password: passInput.value
            });

            if (!result.ok) {
                if (banner) {
                    banner.querySelector('span').textContent = result.error;
                    banner.style.display = 'flex';
                }
                return;
            }

            if (banner) banner.style.display = 'none';
            showToast('Account Created', `Signed up as ${result.user.name} (Worker role). Redirecting...`, 'success');
            setTimeout(() => {
                window.location.href = 'dashboard.html';
            }, 750);
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        bindPasswordToggles();
        initLoginPage();
        initSignupPage();
        if (global.lucide) global.lucide.createIcons();
    });

    global.BuildFlowAuth = {
        getCurrentUser,
        authenticate,
        registerUser,
        logout,
        showToast
    };
})(window);