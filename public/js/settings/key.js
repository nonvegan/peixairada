// Settings › Updates & access › Board key (2026-10-16): whether the board's key is required yet, and a new one — asked
// once more, in a line under the row that says what it does, before it is made (a destructive action looks it).
function showKey() {
  const keyState = state.key;

  if (!keyState) return;
  $('#keyWord').textContent = keyState.required ? 'Required' : 'Not required yet';

  $('#keySay').textContent = keyState.required
    ? 'Every page and request carries the board’s key'
    : 'The board answers a request without it until the app opens with it';

  $('#keyReq').hidden = keyState.required;
}

$('#keyReq').onclick = event =>
  api('PUT', '/api/key')
    .then(keyState => {
      state.key = keyState;
      showKey();
    })
    .catch(err => note(event.target, err.message, true));

const keySure = on => {
  $('#keySure').hidden = !on;
  $('#keyNew').setAttribute('aria-expanded', String(on));
};

$('#keyNew').onclick = () => {
  keySure(true);
  $('#keyNo').focus();
};

$('#keyNo').onclick = () => {
  keySure(false);
  $('#keyNew').focus();
};

$('#keyYes').onclick = async event => {
  const button = event.currentTarget;

  try {
    const { key } = await api('POST', '/api/key/new');

    if (IN_APP && window.PEIX_KEY) post({ type: 'key' });
    else {
      takeKey(key);
      location.reload();
    }
  } catch (err) {
    note(button, `No new key: ${err.message}`, true);
  }
};

$('#lockGo').onclick = async () => {
  const say = $('#lockSay');

  say.classList.remove('err');

  try {
    await api('POST', '/api/key/open');
    say.textContent = "A tab with the key is opening in this Mac's browser — this one follows it.";
  } catch (err) {
    say.classList.add('err');
    say.textContent = err.message;
  }
};

// The key pasted by hand (2026-12-20): where no tab can be opened with a ticket (no osascript: Linux), or a second board
// on another port. Kept only once what answers on the port proves it holds that very key (aliveProven, the key itself
// never sent); with no WebCrypto to check it, the server's 401 says so after.
$('#lockForm').addEventListener('submit', async event => {
  event.preventDefault();
  const say = $('#lockSay');
  const key = $('#lockKey').value.trim();

  const refuse = words => {
    say.classList.add('err');
    say.textContent = words;
  };

  say.classList.remove('err');
  if (!/^[0-9a-f]{64}$/.test(key)) return refuse('A key is 64 hex digits: the whole of the key file');
  const holds = crypto.subtle ? await aliveProven(key).catch(() => null) : true;

  if (holds === null) return refuse('Nothing answers on the board’s port');
  if (!holds) return refuse('Not this board’s key: the one in the key file beside its state');
  takeKey(key);
  location.reload();
});

$('#lockApp').onclick = () => post({ type: 'key' });
$('#lock').addEventListener('cancel', event => event.preventDefault()); // nothing behind it to go back to

$('#updBtn').addEventListener('click', event => {
  const button = event.currentTarget;
  const apply = button.dataset.apply === '1';

  updAsked = Date.now();
  button.disabled = true;

  api('POST', '/api/update', { apply })
    .then(takeUpdate)
    .catch(err => {
      showUpdate();
      note(button, `Could not look: ${err.message}`, true);
    });
});
