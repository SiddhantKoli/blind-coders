/**
  * Voice app builder — deterministic page templates.
  *
  * Pure TypeScript, no VS Code dependency, no network, no LLM, no API
  * key. Each template is a small set of real, working HTML/CSS/JS files
  * ("build me a login page" writes login.html, login.css and login.js
  * into the workspace) plus the spoken words that describe them: what
  * each file does and where to edit it.
  *
  * The Muse-enhanced path (src/museExplain.ts) asks Muse for the same
  * file set; whatever it returns is checked by `parseMuseScaffold`
  * below, and anything invalid falls back to these templates — so a
  * bad model answer can never write broken files into the workspace.
  */

export type AppTemplateId = 'login' | 'signup' | 'form' | 'navbar' | 'dashboard';

export interface ScaffoldFile {
  /** Workspace-relative path, e.g. 'login.html'. */
  path: string;
  /** Spoken: what this file is. */
  description: string;
  /** Spoken: what to change here. */
  editHint: string;
  /** Exact file contents. */
  content: string;
}

export interface AppTemplate {
  id: AppTemplateId;
  /** Spoken label, e.g. 'login page'. */
  label: string;
  files: ScaffoldFile[];
}

export const APP_TEMPLATE_IDS: AppTemplateId[] = [
  'login',
  'signup',
  'form',
  'navbar',
  'dashboard',
];

const LOGIN_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Sign in</title>
  <link rel="stylesheet" href="login.css">
</head>
<body>
  <main class="card">
    <h1>Sign in</h1>
    <p class="hint">Welcome back. Enter your email and password.</p>
    <form id="login-form" novalidate>
      <div class="field">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required>
      </div>
      <div class="field">
        <label for="password">Password</label>
        <div class="password-row">
          <input id="password" name="password" type="password" autocomplete="current-password" required minlength="8">
          <button type="button" id="show-password" aria-controls="password" aria-pressed="false">Show</button>
        </div>
      </div>
      <p class="error" id="form-error" role="alert" hidden></p>
      <button type="submit" class="primary">Sign in</button>
    </form>
    <p class="hint">No account yet? <a href="signup.html">Create one</a>.</p>
    <p class="status" id="form-status" role="status"></p>
  </main>
  <script src="login.js"></script>
</body>
</html>
`;

const FORM_CSS = `.card {
  max-width: 26rem;
  margin: 4rem auto;
  padding: 2rem;
  border: 1px solid #d8d8d8;
  border-radius: 0.75rem;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #1c1c1c;
}

h1 {
  margin: 0 0 0.25rem;
  font-size: 1.5rem;
}

.hint {
  margin: 0 0 1.25rem;
  color: #555;
}

.field {
  margin-bottom: 1rem;
}

.field label {
  display: block;
  margin-bottom: 0.25rem;
  font-weight: 600;
}

.field input,
.field select,
.field textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 0.5rem;
  border: 1px solid #888;
  border-radius: 0.375rem;
  font: inherit;
}

.field input:focus-visible,
.field select:focus-visible,
.field textarea:focus-visible,
button:focus-visible,
a:focus-visible {
  outline: 3px solid #005fcc;
  outline-offset: 2px;
}

.password-row {
  display: flex;
  gap: 0.5rem;
}

.password-row input {
  flex: 1;
}

.error {
  color: #b00020;
  font-weight: 600;
}

.status {
  color: #146c2e;
  font-weight: 600;
}

button.primary {
  width: 100%;
  padding: 0.75rem;
  border: none;
  border-radius: 0.375rem;
  background: #005fcc;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

button.primary:hover {
  background: #004a9e;
}

.checkbox {
  display: flex;
  gap: 0.5rem;
  align-items: flex-start;
  margin-bottom: 1rem;
  font-weight: 400;
}

.checkbox input {
  width: auto;
  margin-top: 0.2rem;
}

.count {
  margin: -0.5rem 0 1rem;
  color: #555;
  font-size: 0.875rem;
  text-align: right;
}
`;

const LOGIN_JS = `'use strict';

var form = document.getElementById('login-form');
var email = document.getElementById('email');
var password = document.getElementById('password');
var error = document.getElementById('form-error');
var status = document.getElementById('form-status');
var showPassword = document.getElementById('show-password');

function showError(message) {
  error.textContent = message;
  error.hidden = false;
  status.textContent = '';
}

showPassword.addEventListener('click', function () {
  var showing = password.type === 'text';
  password.type = showing ? 'password' : 'text';
  showPassword.textContent = showing ? 'Show' : 'Hide';
  showPassword.setAttribute('aria-pressed', String(!showing));
});

form.addEventListener('submit', function (event) {
  event.preventDefault();
  error.hidden = true;
  var address = email.value.trim();
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(address)) {
    showError('Enter a valid email address, like you@example.com.');
    email.focus();
    return;
  }
  if (password.value.length < 8) {
    showError('Your password needs at least 8 characters.');
    password.focus();
    return;
  }
  // Demo sign-in: any valid email and 8+ character password is accepted.
  // Replace this with a real sign-in request to your server.
  status.textContent = 'Signed in as ' + address + '.';
});
`;

const SIGNUP_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Create an account</title>
  <link rel="stylesheet" href="signup.css">
</head>
<body>
  <main class="card">
    <h1>Create an account</h1>
    <p class="hint">It takes less than a minute.</p>
    <form id="signup-form" novalidate>
      <div class="field">
        <label for="name">Your name</label>
        <input id="name" name="name" type="text" autocomplete="name" required>
      </div>
      <div class="field">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required>
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" name="password" type="password" autocomplete="new-password" required minlength="8">
        <p class="hint" id="password-strength" role="status"></p>
      </div>
      <div class="field">
        <label for="confirm-password">Confirm password</label>
        <input id="confirm-password" name="confirm-password" type="password" autocomplete="new-password" required>
      </div>
      <label class="checkbox">
        <input id="terms" name="terms" type="checkbox" required>
        I agree to the terms and privacy policy.
      </label>
      <p class="error" id="form-error" role="alert" hidden></p>
      <button type="submit" class="primary">Create account</button>
    </form>
    <p class="hint">Already have an account? <a href="login.html">Sign in</a>.</p>
    <p class="status" id="form-status" role="status"></p>
  </main>
  <script src="signup.js"></script>
</body>
</html>
`;

const SIGNUP_JS = `'use strict';

var form = document.getElementById('signup-form');
var name = document.getElementById('name');
var email = document.getElementById('email');
var password = document.getElementById('password');
var confirmPassword = document.getElementById('confirm-password');
var terms = document.getElementById('terms');
var strength = document.getElementById('password-strength');
var error = document.getElementById('form-error');
var status = document.getElementById('form-status');

function passwordStrength(value) {
  var score = 0;
  if (value.length >= 8) { score += 1; }
  if (value.length >= 12) { score += 1; }
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) { score += 1; }
  if (/[0-9]/.test(value)) { score += 1; }
  if (/[^A-Za-z0-9]/.test(value)) { score += 1; }
  if (score <= 2) { return 'Weak password.'; }
  if (score === 3) { return 'Okay password.'; }
  return 'Strong password.';
}

password.addEventListener('input', function () {
  strength.textContent = password.value ? passwordStrength(password.value) : '';
});

function showError(message, field) {
  error.textContent = message;
  error.hidden = false;
  status.textContent = '';
  if (field) { field.focus(); }
}

form.addEventListener('submit', function (event) {
  event.preventDefault();
  error.hidden = true;
  if (!name.value.trim()) {
    showError('Enter your name.', name);
    return;
  }
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email.value.trim())) {
    showError('Enter a valid email address, like you@example.com.', email);
    return;
  }
  if (password.value.length < 8) {
    showError('Your password needs at least 8 characters.', password);
    return;
  }
  if (password.value !== confirmPassword.value) {
    showError('The two passwords do not match.', confirmPassword);
    return;
  }
  if (!terms.checked) {
    showError('Please agree to the terms to continue.', terms);
    return;
  }
  // Demo sign-up: nothing is sent anywhere yet.
  // Replace this with a real sign-up request to your server.
  status.textContent = 'Welcome, ' + name.value.trim() + '! Your account is ready.';
});
`;

const FORM_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Contact us</title>
  <link rel="stylesheet" href="form.css">
</head>
<body>
  <main class="card">
    <h1>Contact us</h1>
    <p class="hint">We usually reply within one working day.</p>
    <form id="contact-form" novalidate>
      <div class="field">
        <label for="name">Your name</label>
        <input id="name" name="name" type="text" autocomplete="name" required>
      </div>
      <div class="field">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required>
      </div>
      <div class="field">
        <label for="topic">Topic</label>
        <select id="topic" name="topic">
          <option value="general">General question</option>
          <option value="support">Support</option>
          <option value="feedback">Feedback</option>
          <option value="other">Something else</option>
        </select>
      </div>
      <div class="field">
        <label for="message">Message</label>
        <textarea id="message" name="message" rows="5" maxlength="500" required></textarea>
      </div>
      <p class="count" id="message-count">0 of 500 characters</p>
      <label class="checkbox">
        <input id="subscribe" name="subscribe" type="checkbox">
        Send me occasional updates by email.
      </label>
      <p class="error" id="form-error" role="alert" hidden></p>
      <button type="submit" class="primary">Send message</button>
    </form>
    <p class="status" id="form-status" role="status"></p>
  </main>
  <script src="form.js"></script>
</body>
</html>
`;

const FORM_JS = `'use strict';

var form = document.getElementById('contact-form');
var name = document.getElementById('name');
var email = document.getElementById('email');
var message = document.getElementById('message');
var count = document.getElementById('message-count');
var error = document.getElementById('form-error');
var status = document.getElementById('form-status');

message.addEventListener('input', function () {
  count.textContent = message.value.length + ' of 500 characters';
});

function showError(text, field) {
  error.textContent = text;
  error.hidden = false;
  status.textContent = '';
  if (field) { field.focus(); }
}

form.addEventListener('submit', function (event) {
  event.preventDefault();
  error.hidden = true;
  if (!name.value.trim()) {
    showError('Enter your name.', name);
    return;
  }
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email.value.trim())) {
    showError('Enter a valid email address, like you@example.com.', email);
    return;
  }
  if (message.value.trim().length < 10) {
    showError('Your message needs at least 10 characters.', message);
    return;
  }
  // Demo form: nothing is sent anywhere yet.
  // Replace this with a real submit request to your server.
  status.textContent = 'Thanks, ' + name.value.trim() + '! Your message was sent.';
  form.reset();
  count.textContent = '0 of 500 characters';
});
`;

const NAVBAR_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Acme — Home</title>
  <link rel="stylesheet" href="navbar.css">
</head>
<body>
  <header class="site-header">
    <a class="brand" href="navbar.html">Acme</a>
    <button type="button" id="menu-button" aria-expanded="false" aria-controls="main-nav">
      Menu
    </button>
    <nav id="main-nav" aria-label="Main">
      <a href="navbar.html" aria-current="page">Home</a>
      <a href="#features">Features</a>
      <a href="#pricing">Pricing</a>
      <a href="#about">About</a>
      <a href="login.html">Sign in</a>
    </nav>
  </header>
  <main>
    <h1>Welcome to Acme</h1>
    <p>This page exists to show the navigation bar above. Replace this
    content with your own, and point the links at your real pages.</p>
    <section id="features"><h2>Features</h2><p>What your product does.</p></section>
    <section id="pricing"><h2>Pricing</h2><p>What it costs.</p></section>
    <section id="about"><h2>About</h2><p>Who you are.</p></section>
  </main>
  <script src="navbar.js"></script>
</body>
</html>
`;

const NAVBAR_CSS = `body {
  margin: 0;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #1c1c1c;
}

.site-header {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 1rem;
  background: #1c1c1c;
  color: #fff;
}

.brand {
  font-size: 1.25rem;
  font-weight: 700;
  color: #fff;
  text-decoration: none;
}

#menu-button {
  display: none;
  margin-left: auto;
  padding: 0.5rem 0.75rem;
  border: 1px solid #fff;
  border-radius: 0.375rem;
  background: transparent;
  color: #fff;
  font: inherit;
  cursor: pointer;
}

#main-nav {
  display: flex;
  gap: 1rem;
  margin-left: auto;
}

#main-nav a {
  color: #fff;
  text-decoration: none;
  padding: 0.25rem 0;
}

#main-nav a:hover,
#main-nav a:focus-visible {
  text-decoration: underline;
}

a:focus-visible,
button:focus-visible {
  outline: 3px solid #005fcc;
  outline-offset: 2px;
}

main {
  max-width: 44rem;
  margin: 0 auto;
  padding: 2rem 1rem;
}

@media (max-width: 40rem) {
  #menu-button {
    display: block;
  }

  #main-nav {
    display: none;
    flex-direction: column;
    gap: 0.5rem;
    width: 100%;
  }

  #main-nav.open {
    display: flex;
  }

  .site-header {
    flex-wrap: wrap;
  }
}
`;

const NAVBAR_JS = `'use strict';

var button = document.getElementById('menu-button');
var nav = document.getElementById('main-nav');

function setOpen(open) {
  nav.classList.toggle('open', open);
  button.setAttribute('aria-expanded', String(open));
  button.textContent = open ? 'Close' : 'Menu';
}

button.addEventListener('click', function () {
  setOpen(!nav.classList.contains('open'));
});

document.addEventListener('keydown', function (event) {
  if (event.key === 'Escape' && nav.classList.contains('open')) {
    setOpen(false);
    button.focus();
  }
});

nav.addEventListener('click', function (event) {
  // On a small screen, close the menu once a link is chosen.
  if (event.target.tagName === 'A' && nav.classList.contains('open')) {
    setOpen(false);
  }
});
`;

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Dashboard</title>
  <link rel="stylesheet" href="dashboard.css">
</head>
<body>
  <div class="layout">
    <aside class="sidebar">
      <p class="brand">Acme</p>
      <nav aria-label="Dashboard">
        <a href="dashboard.html" aria-current="page">Overview</a>
        <a href="#orders">Orders</a>
        <a href="#customers">Customers</a>
        <a href="#settings">Settings</a>
      </nav>
    </aside>
    <div class="content">
      <header class="topbar">
        <h1>Overview</h1>
        <button type="button" id="refresh">Refresh</button>
      </header>
      <p class="hint" id="updated" role="status"></p>
      <section class="stats" id="stats" aria-label="Key numbers"></section>
      <section>
        <h2>Recent activity</h2>
        <table>
          <thead>
            <tr><th scope="col">When</th><th scope="col">What</th><th scope="col">Amount</th></tr>
          </thead>
          <tbody id="activity"></tbody>
        </table>
      </section>
    </div>
  </div>
  <script src="dashboard.js"></script>
</body>
</html>
`;

const DASHBOARD_CSS = `body {
  margin: 0;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  color: #1c1c1c;
}

.layout {
  display: grid;
  grid-template-columns: 12rem 1fr;
  min-height: 100vh;
}

.sidebar {
  padding: 1rem;
  background: #1c1c1c;
  color: #fff;
}

.sidebar .brand {
  margin: 0 0 1rem;
  font-size: 1.25rem;
  font-weight: 700;
}

.sidebar nav {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.sidebar a {
  color: #fff;
  text-decoration: none;
  padding: 0.25rem 0;
}

.sidebar a:hover,
.sidebar a:focus-visible {
  text-decoration: underline;
}

.content {
  padding: 1.5rem;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.topbar h1 {
  margin: 0;
}

#refresh {
  padding: 0.5rem 0.75rem;
  border: 1px solid #888;
  border-radius: 0.375rem;
  background: #fff;
  font: inherit;
  cursor: pointer;
}

.hint {
  color: #555;
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  gap: 1rem;
  margin: 1rem 0;
}

.stat {
  padding: 1rem;
  border: 1px solid #d8d8d8;
  border-radius: 0.75rem;
}

.stat p {
  margin: 0;
}

.stat .value {
  font-size: 1.5rem;
  font-weight: 700;
}

.stat .label {
  color: #555;
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: 0.5rem;
  border-bottom: 1px solid #d8d8d8;
  text-align: left;
}

a:focus-visible,
button:focus-visible {
  outline: 3px solid #005fcc;
  outline-offset: 2px;
}

@media (max-width: 40rem) {
  .layout {
    grid-template-columns: 1fr;
  }

  .sidebar nav {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 1rem;
  }
}
`;

const DASHBOARD_JS = `'use strict';

// Demo data: replace these arrays with a fetch to your real API.
var stats = [
  { label: 'Orders today', value: '128' },
  { label: 'Revenue today', value: '$4,210' },
  { label: 'New customers', value: '36' },
  { label: 'Open tickets', value: '7' },
];

var activity = [
  { when: '09:41', what: 'Order #1042 placed', amount: '$129.00' },
  { when: '09:12', what: 'Order #1041 placed', amount: '$84.50' },
  { when: '08:58', what: 'Refund issued for order #1036', amount: '-$42.00' },
  { when: '08:30', what: 'New customer signed up', amount: '' },
];

var statsSection = document.getElementById('stats');
var activityBody = document.getElementById('activity');
var updated = document.getElementById('updated');
var refresh = document.getElementById('refresh');

function render() {
  statsSection.innerHTML = stats.map(function (stat) {
    return '<div class="stat"><p class="value">' + stat.value +
      '</p><p class="label">' + stat.label + '</p></div>';
  }).join('');
  activityBody.innerHTML = activity.map(function (row) {
    return '<tr><td>' + row.when + '</td><td>' + row.what +
      '</td><td>' + row.amount + '</td></tr>';
  }).join('');
  updated.textContent = 'Last updated ' + new Date().toLocaleTimeString() + '.';
}

refresh.addEventListener('click', render);
render();
`;

export const APP_TEMPLATES: Record<AppTemplateId, AppTemplate> = {
  login: {
    id: 'login',
    label: 'login page',
    files: [
      {
        path: 'login.html',
        description: 'the page itself, with the email and password fields',
        editHint: 'To change the heading or the fields, edit login.html.',
        content: LOGIN_HTML,
      },
      {
        path: 'login.css',
        description: 'the look: colours, spacing, and the centred card',
        editHint: 'To change the colours or spacing, edit login.css.',
        content: FORM_CSS,
      },
      {
        path: 'login.js',
        description:
          'what happens when you sign in: it checks the email and the password and shows an error when something is wrong',
        editHint:
          'To change the sign-in check, edit login.js. Right now it accepts any valid email with a password of 8 or more characters, so swap in your real sign-in there.',
        content: LOGIN_JS,
      },
    ],
  },
  signup: {
    id: 'signup',
    label: 'signup form',
    files: [
      {
        path: 'signup.html',
        description: 'the page itself, with the name, email and password fields',
        editHint: 'To change the heading or the fields, edit signup.html.',
        content: SIGNUP_HTML,
      },
      {
        path: 'signup.css',
        description: 'the look: colours, spacing, and the centred card',
        editHint: 'To change the colours or spacing, edit signup.css.',
        content: FORM_CSS,
      },
      {
        path: 'signup.js',
        description:
          'what happens when you create an account: it checks the name, email, password strength and that the two passwords match',
        editHint:
          'To change the sign-up checks, edit signup.js. Right now nothing is sent anywhere, so wire in your real sign-up there.',
        content: SIGNUP_JS,
      },
    ],
  },
  form: {
    id: 'form',
    label: 'form',
    files: [
      {
        path: 'form.html',
        description: 'the page itself, with the name, email, topic and message fields',
        editHint: 'To change the heading or the fields, edit form.html.',
        content: FORM_HTML,
      },
      {
        path: 'form.css',
        description: 'the look: colours, spacing, and the centred card',
        editHint: 'To change the colours or spacing, edit form.css.',
        content: FORM_CSS,
      },
      {
        path: 'form.js',
        description:
          'what happens when you send it: it checks the name, email and message, counts the characters, and shows a thank-you message',
        editHint:
          'To change what happens on send, edit form.js. Right now nothing is sent anywhere, so wire in your real submit there.',
        content: FORM_JS,
      },
    ],
  },
  navbar: {
    id: 'navbar',
    label: 'navbar',
    files: [
      {
        path: 'navbar.html',
        description: 'the page itself, with the header, the brand, and the navigation links',
        editHint: 'To change the links or the page content, edit navbar.html.',
        content: NAVBAR_HTML,
      },
      {
        path: 'navbar.css',
        description: 'the look: the dark header bar, the links, and the small-screen menu layout',
        editHint: 'To change the colours or the small-screen breakpoint, edit navbar.css.',
        content: NAVBAR_CSS,
      },
      {
        path: 'navbar.js',
        description:
          'the menu behaviour: it opens and closes the menu, closes it with Escape, and closes it after a link is chosen on a small screen',
        editHint: 'To change the menu behaviour, edit navbar.js.',
        content: NAVBAR_JS,
      },
    ],
  },
  dashboard: {
    id: 'dashboard',
    label: 'dashboard',
    files: [
      {
        path: 'dashboard.html',
        description: 'the page itself, with the sidebar, the stat cards, and the recent activity table',
        editHint: 'To change the sidebar links or the table columns, edit dashboard.html.',
        content: DASHBOARD_HTML,
      },
      {
        path: 'dashboard.css',
        description: 'the look: the sidebar layout, the stat cards, and the table',
        editHint: 'To change the layout or the colours, edit dashboard.css.',
        content: DASHBOARD_CSS,
      },
      {
        path: 'dashboard.js',
        description:
          'the numbers: it fills in the stat cards and the activity table from the demo data, and the refresh button updates them',
        editHint:
          'To show your real numbers, edit dashboard.js. Right now the numbers are demo data in two lists at the top, so replace them with a fetch to your API.',
        content: DASHBOARD_JS,
      },
    ],
  },
};

/**
  * Spoken names for a template, after the build verb has been stripped
  * ("build me a login page" -> "login page"). Both spellings are listed
  * where people vary (signup / sign up, navbar / nav bar).
  */
const SPOKEN_TEMPLATE_NAMES: Record<string, AppTemplateId> = {
  'login page': 'login',
  'log in page': 'login',
  'login form': 'login',
  'sign in page': 'login',
  'sign in form': 'login',
  'signup form': 'signup',
  'sign up form': 'signup',
  'signup page': 'signup',
  'sign up page': 'signup',
  'registration form': 'signup',
  'register form': 'signup',
  form: 'form',
  'contact form': 'form',
  'feedback form': 'form',
  navbar: 'navbar',
  'nav bar': 'navbar',
  'navigation bar': 'navbar',
  navigation: 'navbar',
  header: 'navbar',
  dashboard: 'dashboard',
  'dashboard page': 'dashboard',
  'admin dashboard': 'dashboard',
};

/** Resolve a spoken template name (verb already stripped) to a template. */
export function resolveSpokenTemplateName(name: string): AppTemplateId | undefined {
  // Own-key only: "build me a constructor" must not resolve through
  // Object.prototype to the Object constructor as a template id.
  const key = name.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SPOKEN_TEMPLATE_NAMES, key)
    ? SPOKEN_TEMPLATE_NAMES[key]
    : undefined;
}

/**
  * Spoken walkthrough of what was just built: what files, what each
  * does, and where to edit. This is the answer to "what did you just
  * build" as well as the report spoken right after scaffolding.
  */
export function describeTemplate(template: AppTemplate): string {
  const noun = template.files.length === 1 ? 'file' : 'files';
  const parts = template.files.map(
    (file) => `${file.path} — ${file.description}.`,
  );
  const hints = template.files.map((file) => file.editHint);
  return [
    `I built a ${template.label}: ${template.files.length} ${noun}.`,
    ...parts,
    ...hints,
  ].join(' ');
}

/**
  * Check one scaffold file before it is written. Returns a spoken-ready
  * reason when the file is unusable, or undefined when it is fine.
  * HTML needs a doctype and a closing html tag; CSS needs balanced
  * braces; JavaScript must parse (checked with the Function
  * constructor, which throws on a syntax error without running it).
  */
export function validateScaffoldFile(path: string, content: string): string | undefined {
  if (content.length > 200_000) {
    return `${path} is far too large for a starter page.`;
  }
  if (!content.trim()) {
    return `${path} is empty.`;
  }
  if (/\.html?$/i.test(path)) {
    const lower = content.toLowerCase();
    if (!lower.includes('<!doctype html>')) {
      return `${path} is missing its doctype.`;
    }
    if (!lower.includes('</html>')) {
      return `${path} is missing its closing html tag.`;
    }
    if (lower.includes('<form') && !lower.includes('</form>')) {
      return `${path} has a form that never closes.`;
    }
    if (lower.includes('<script') && !lower.includes('</script>')) {
      return `${path} has a script tag that never closes.`;
    }
    return undefined;
  }
  if (/\.css$/i.test(path)) {
    const opens = (content.match(/{/g) ?? []).length;
    const closes = (content.match(/}/g) ?? []).length;
    if (opens !== closes) {
      return `${path} has unbalanced braces.`;
    }
    return undefined;
  }
  if (/\.js$/i.test(path)) {
    try {
      // eslint-disable-next-line no-new-func
      new Function(content);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'syntax error';
      return `${path} has a JavaScript error: ${message}.`;
    }
    return undefined;
  }
  return undefined;
}

/**
  * Read a Muse answer that should be a JSON object mapping each
  * template file path to its full contents, e.g.
  * `{"login.html": "<!DOCTYPE html>…", "login.css": "…", "login.js": "…"}`.
  * Code fences and surrounding prose are tolerated; anything else —
  * unparseable JSON, a missing file, an empty file, a file that fails
  * `validateScaffoldFile` — returns undefined so the caller falls back
  * to the deterministic template instead of writing broken files.
  */
export function parseMuseScaffold(
  responseText: string,
  template: AppTemplate,
): ScaffoldFile[] | undefined {
  const withoutFences = responseText
    .replace(/```(?:json|javascript|html|css)?\s*/gi, '```')
    .replace(/```/g, '');
  const start = withoutFences.indexOf('{');
  const end = withoutFences.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(withoutFences.slice(start, end + 1));
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  const files: ScaffoldFile[] = [];
  for (const expected of template.files) {
    const content = record[expected.path];
    if (typeof content !== 'string') {
      return undefined;
    }
    const problem = validateScaffoldFile(expected.path, content);
    if (problem) {
      return undefined;
    }
    files.push({ ...expected, content });
  }
  return files;
}
