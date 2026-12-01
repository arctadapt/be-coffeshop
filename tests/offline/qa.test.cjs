const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm, readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const Module = require('node:module');
const { createImageStorage, ownedName } = require('../../utils/imageStorage');
const { validateEnv } = require('../../utils/validateEnv');
const png = Buffer.from([137,80,78,71,13,10,26,10]);
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const origin = 'https://coffee.example';
const env = { NODE_ENV:'development', PUBLIC_API_ORIGIN:origin };
function load(file, stubs) {
  const original = Module._load;
  delete require.cache[require.resolve(file)];
  Module._load = function(request, parent, ...args) { return Object.hasOwn(stubs, request) ? stubs[request] : original.call(this, request, parent, ...args); };
  try { return require(file); } finally { Module._load = original; }
}
test('local storage validates signature and safely saves/deletes generated name', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'coffee-images-'));
  try {
    const storage = createImageStorage({ env, directory, id:()=>ID });
    const url = await storage.save(png);
    assert.equal(url, `${origin}/uploads/${ID}.png`);
    assert.deepEqual(await readFile(join(directory, `${ID}.png`)), png);
    await assert.rejects(storage.save(Buffer.from('bad')), {status:422});
    await storage.remove(`https://foreign.example/uploads/${ID}.png`);
    assert.deepEqual(await readFile(join(directory, `${ID}.png`)), png);
    await storage.remove(url);
    await assert.rejects(readFile(join(directory, `${ID}.png`)), {code:'ENOENT'});
  } finally { await rm(directory, {recursive:true,force:true}); }
});
test('storage path parser rejects external URL, traversal and encoded separators', () => {
  for (const value of ['https://foreign.example/uploads/a.png', '../a.png', `${origin}/uploads/%2fetc.png`, `${origin}/uploads/a.png?x=1`, `${origin}/uploads/sub/a.png`]) assert.equal(ownedName(value,origin),null);
});
test('blob adapter uses private namespace, stable application URL and scoped deletion', async () => {
  const calls=[]; const stream = new ReadableStream({start(controller){controller.enqueue(png);controller.close();}});
  const sdk=async()=>({put:async(...args)=>calls.push(['put',...args]),get:async(...args)=>{calls.push(['get',...args]);return {statusCode:200,stream};},del:async(...args)=>calls.push(['del',...args])});
  const storage=createImageStorage({env:{...env,IMAGE_STORAGE_DRIVER:'blob',BLOB_READ_WRITE_TOKEN:'mock'},sdk,id:()=>ID});
  const url=await storage.save(png), name=`blob-${ID}.png`;
  assert.equal(url,`${origin}/uploads/${name}`);
  assert.equal(calls[0][1],`coffee-shop/images/${name}`);
  assert.equal(calls[0][3].access,'private');assert.equal(calls[0][3].allowOverwrite,false);
  assert.equal((await storage.read(name)).contentType,'image/png');
  assert.equal(await storage.read('foreign.png'),null);
  await storage.remove(url);assert.equal(calls[2][1],`coffee-shop/images/${name}`);
});
test('asynchronous image persistence cleans up failed upload replacement and preserves old reference', async () => {
  const calls=[]; const {withMasterImage}=load('../../utils/masterImage',{'../middleware/upload':{saveFile:async()=>{calls.push('upload');return 'new';},deleteFile:async name=>calls.push('delete '+name)}});
  await assert.rejects(withMasterImage({file:{buffer:png}},'old',async name=>{assert.equal(name,'new');throw Error('db');}));
  assert.deepEqual(calls,['upload','delete new']);
});
test('public menu opt-in rejects unlisted merchant without database access', async () => {
  const prior=process.env.PUBLIC_MENU_MERCHANT_IDS; process.env.PUBLIC_MENU_MERCHANT_IDS=ID;
  try {const controller=load('../../controllers/menuController',{'../models':{merchant:{findOne:async()=>assert.fail('unexpected DB lookup')}}});
    const result=await new Promise(resolve=>controller.publicMerchant({get:()=>OTHER},{},resolve));assert.equal(result.status,404);
  } finally {if(prior===undefined)delete process.env.PUBLIC_MENU_MERCHANT_IDS;else process.env.PUBLIC_MENU_MERCHANT_IDS=prior;}
});
test('public product detail restricts category ownership, deleted rows and response fields', async()=>{
  let query;const controller=load('../../controllers/menuController',{'../models':{merchant:{},category:{},addon:{},product:{findOne:async q=>{query=q;return null;}}}});
  const result=await new Promise(resolve=>controller.detail({params:{id:OTHER},publicMerchantId:ID},{},resolve));
  assert.equal(result.status,404);assert.deepEqual(query.where,{deletedAt:null,id:OTHER});assert.equal(query.include[0].where.merchant_id,ID);assert.equal(query.include[0].required,true);assert.equal(query.include[1].where.deletedAt,null);assert.ok(!query.attributes.includes('recipe'));
});
test('public menu pagination rejects excessive limits',async()=>{
  const controller=load('../../controllers/menuController',{'../models':{product:{findAll:async()=>assert.fail('unexpected query')}}});
  assert.equal((await new Promise(resolve=>controller.products({query:{limit:101}},{},resolve))).status,422);
});
test('storage env and public merchant list reject invalid configuration',()=>{
  const base={...env,DB_USER:'u',DB_PASS:'p',DB_NAME:'n',DB_HOST:'localhost',DB_PORT:'5432',JWT_SECRET:'a',JWT_REFRESH_SECRET:'b'};
  assert.equal(validateEnv({...base,PUBLIC_MENU_MERCHANT_IDS:ID}),true);
  assert.throws(()=>validateEnv({...base,IMAGE_STORAGE_DRIVER:'blob'}),/BLOB_READ_WRITE_TOKEN/);
  assert.throws(()=>validateEnv({...base,PUBLIC_MENU_MERCHANT_IDS:'invalid'}),/PUBLIC_MENU_MERCHANT_IDS/);
  assert.throws(()=>validateEnv({...base,PUBLIC_API_ORIGIN:'https://coffee.example/path'}),/PUBLIC_API_ORIGIN/);
});
