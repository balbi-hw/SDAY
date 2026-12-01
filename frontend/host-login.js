const dialog = document.querySelector('#host-login');
const form = document.querySelector('#login-form');
const password = document.querySelector('#host-password');
const errorMessage = document.querySelector('#login-error');
const submit = document.querySelector('#login-submit');
let submitting = false;

function openLogin() {
  errorMessage.textContent = '';
  dialog.showModal();
}

document.querySelector('#open-login').addEventListener('click', openLogin);
document.querySelector('#cancel-login').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  password.value = '';
  document.querySelector('#open-login').focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitting) return;
  submitting = true;
  submit.disabled = true;
  submit.textContent = '확인 중…';
  errorMessage.textContent = '';
  const enteredPassword = password.value;
  password.value = '';
  try {
    const response = await fetch('/api/host/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: enteredPassword }),
    });
    const result = await response.json();
    if (!response.ok) {
      errorMessage.textContent = result.message;
      password.focus();
      return;
    }
    window.location.replace('/host/admin');
  } catch {
    errorMessage.textContent = '서버에 연결하지 못했습니다. 다시 시도해주세요.';
    password.focus();
  } finally {
    submitting = false;
    submit.disabled = false;
    submit.textContent = '진행자 페이지로 이동';
  }
});

openLogin();
