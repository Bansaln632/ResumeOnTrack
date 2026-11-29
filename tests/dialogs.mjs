export async function mockDialogs(page, {remote = true, autoReview = true, passphrase = 'test-vault-passphrase'} = {}) {
 page.on('dialog', async dialog => {
  const message = dialog.message();
  if (message.includes('vault') && dialog.type() === 'prompt') {
   await dialog.accept(passphrase);
  } else if (dialog.type() === 'prompt') {
   await dialog.accept(dialog.defaultValue());
  } else {
   await dialog.accept();
  }
 });
 if(autoReview)await page.addInitScript(send=>{
  new MutationObserver(records=>{
   for(const {target} of records){
    if(target.id==='privacyReview'&&target.open){
     target.querySelector(send?'button[value=send]':'button[value=local]').click();
    }
   }
  }).observe(document,{subtree:true,attributes:true,attributeFilter:['open']});
 },remote);
}

