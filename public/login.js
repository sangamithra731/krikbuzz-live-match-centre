let mode = new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'login';

const $ = (id) => document.getElementById(id);

function applyMode() {
  if (mode === 'signup') {
    $('form-title').textContent = 'Create your account';
    $('form-sub').textContent = 'Join the match centre — predict, chat and play.';
    $('name-field').style.display = '';
    $('submit-btn').textContent = 'Sign up';
    $('switch-text').textContent = 'Already have an account?';
    $('switch-link').textContent = 'Sign in';
  } else {
    $('form-title').textContent = 'Welcome back';
    $('form-sub').textContent = 'Sign in to predict, chat and play the Super Over.';
    $('name-field').style.display = 'none';
    $('submit-btn').textContent = 'Sign in';
    $('switch-text').textContent = 'New here?';
    $('switch-link').textContent = 'Create an account';
  }
  $('error').textContent = '';
}

$('switch-link').onclick = (e) => {
  e.preventDefault();
  mode = mode === 'login' ? 'signup' : 'login';
  applyMode();
};

$('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  $('error').textContent = '';
  $('submit-btn').disabled = true;

  const email = $('email').value.trim();
  const password = $('password').value;
  const name = $('name').value.trim();

  const body = mode === 'login' ? { email, password } : { email, password, name };

  try {
    const res = await fetch(`/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) {
      $('error').textContent = data.error || 'Something went wrong';
      $('submit-btn').disabled = false;
      return;
    }
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    location.href = '/';
  } catch {
    $('error').textContent = 'Network error. Try again.';
    $('submit-btn').disabled = false;
  }
};

applyMode();