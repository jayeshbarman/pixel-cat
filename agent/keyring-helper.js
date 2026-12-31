// GJS helper — run with `gjs -m`, not node. Keeps the cat's keys in the
// GNOME keyring through libsecret, which handles locked keyrings and unlock
// prompts properly. NAME is anthropic-api-key or custom-api-key.
//
//   gjs -m keyring-helper.js lookup NAME   prints the key; exit 1 if none
//   gjs -m keyring-helper.js store NAME    reads the key from stdin, saves it
//   gjs -m keyring-helper.js clear NAME    removes it
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import Secret from 'gi://Secret?version=1';
import System from 'system';

const SCHEMA = new Secret.Schema('io.github.jayesh.PixelCat', Secret.SchemaFlags.NONE, {
  key: Secret.SchemaAttributeType.STRING,
});
const NAMES = {
  'anthropic-api-key': 'Pixel Cat: Anthropic API key',
  'custom-api-key': 'Pixel Cat: custom brain key',
};

function readStdinLine() {
  const input = new Gio.DataInputStream({
    base_stream: new GioUnix.InputStream({fd: 0, close_fd: false}),
  });
  const [line] = input.read_line_utf8(null);
  return (line ?? '').trim();
}

const [command, name] = System.programArgs;
if (!NAMES[name]) {
  printerr(`usage: gjs -m keyring-helper.js lookup|store|clear ${Object.keys(NAMES).join('|')}`);
  System.exit(2);
}
const ATTRIBUTES = {key: name};

try {
  switch (command) {
  case 'lookup': {
    const key = Secret.password_lookup_sync(SCHEMA, ATTRIBUTES, null);
    if (!key)
      System.exit(1);
    print(key);
    break;
  }
  case 'store': {
    const key = readStdinLine();
    if (!key) {
      printerr('No key given.');
      System.exit(2);
    }
    Secret.password_store_sync(SCHEMA, ATTRIBUTES, Secret.COLLECTION_DEFAULT, NAMES[name], key, null);
    break;
  }
  case 'clear':
    Secret.password_clear_sync(SCHEMA, ATTRIBUTES, null);
    break;
  default:
    printerr('usage: gjs -m keyring-helper.js lookup|store|clear NAME');
    System.exit(2);
  }
} catch (e) {
  printerr(`keyring: ${e.message}`);
  System.exit(3);
}
