export function mockDialogs(page, {remote = true, passphrase = 'test-vault-passphrase'} = {}) {
 page.on('dialog', async dialog => {
  const message = dialog.message();
  if (message.includes('vault') && dialog.type() === 'prompt') {
   await dialog.accept(passphrase);
  } else if (message.startsWith('Use remote AI?') && !remote) {
   await dialog.dismiss();
  } else if (dialog.type() === 'prompt') {
   await dialog.accept(dialog.defaultValue());
  } else {
   await dialog.accept();
  }
 });
}
