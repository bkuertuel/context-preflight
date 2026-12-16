"""Build, mount, query and verify two local Knolo images, with fresh publisher and receiver homes."""
import asyncio, json, os, subprocess, shutil, hashlib, sys, tempfile
from pathlib import Path
from review import decide

here=Path(__file__).resolve().parent
modules=here/'node_modules'
node=shutil.which("node")
bins={k:modules/'@knolo'/k/'bin'/('knolo.mjs' if k=='cli' else 'knolo-'+k+'.mjs') for k in ('cli','mcp','box')}
def get(file):
    return file.read_text(encoding="utf-8")
def put(file,text):
    file.write_text(text.replace('\r\n','\n').rstrip()+'\n',encoding='utf-8',newline='\n')
def save(file,value):
    put(file,json.dumps(value,ensure_ascii=False,indent=2))
def env(home):
    keys={'PATH','SYSTEMROOT','SYSTEMDRIVE','COMSPEC','PATHEXT','WINDIR','OS','LANG','PROCESSOR_ARCHITECTURE'}
    environment={k:v for k,v in os.environ.items() if k.upper() in keys}
    environment.update({k:str(home) for k in ('USERPROFILE','HOME','TMP','TEMP','TMPDIR','APPDATA','LOCALAPPDATA','XDG_CONFIG_HOME','XDG_DATA_HOME')})
    environment.update(GROK_HOME=str(home/'grok'),NO_COLOR='1')
    return environment
def run(home,tool,*args,fail=False):
    r=subprocess.run([node,str(bins[tool]),*map(str,args)],cwd=home,env=env(home),encoding='utf8',
                     errors='replace',capture_output=True,timeout=22)
    output=(r.stdout + r.stderr).strip()
    if (r.returncode!=0)!=fail:
        raise RuntimeError(f'{tool} {args[:2]} exit {r.returncode} {output[:720]}')
    return output
def build(home,edition):
    home.mkdir()
    skills=home/'skills'
    for folder in [home/'grok',home/'empty',skills/'review-rule',skills/'release-events']:
        folder.mkdir(parents=True)
    put(skills/'review-rule/SKILL.md',get(here/'guide.md'))
    log='# Amberline release log\n\n'+get(here/(edition+'.tsv'))
    put(skills/'release-events/SKILL.md',log)
    cfg=home/'box.json'
    run(home,'box','init','--config',cfg,'--skills',skills,'--managed-skills',home/'empty','--agent','publisher')
    run(home,'box','build','--config',cfg)
    src=home/'.knolo'/'box'
    pin=json.loads(get(src/'pins.json'))['scopes']['skills']
    return src, {key:pin[key] for key in ('sha256','stateRoot')}
def mount(home,source,pin):
    home.mkdir()
    for name in ['skills.v5','policy.json']:
        shutil.copyfile(source/name,home/name)
    assert hashlib.sha256((home/'skills.v5').read_bytes()).hexdigest()==pin['sha256']
    run(home,'cli','verify',home/'skills.v5')
    run(home,'cli','mount','add','sha256:'+pin['sha256'],'--path',home/'skills.v5','--policy',home/'policy.json',
        '--config',home/'mount.json','--id','skills','--agent','reader','--audit-dir',home/'audit')
    config=json.loads(get(home/'mount.json'))
    assert len(config['mounts'])==1 and config['mounts'][0]['principal']=='box:reader'

async def query(home,pin):
    session=await asyncio.create_subprocess_exec(node,str(bins['mcp']),'--config',str(home/'mount.json'),
        env=env(home),cwd=home,stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE)
    seq=0
    async def call(method,params,notify=False):
        nonlocal seq
        seq+=1
        message=dict(jsonrpc="2.0",method=method,params=params)
        if not notify:message['id']=seq
        session.stdin.write((json.dumps(message)+'\n').encode())
        await session.stdin.drain()
        if notify:return
        while True:
            line=await asyncio.wait_for(session.stdout.readline(),8)
            if not line:
                raise RuntimeError((await session.stderr.read())[:400])
            response=json.loads(line)
            if response.get('id')==seq:
                if 'error' in response:raise RuntimeError(response['error'])
                return response['result']
    async def tool(name,**args):
        r=await call('tools/call',dict(name=name,arguments=args))
        if r.get('isError'):raise RuntimeError(str(r)[:420])
        return r['structuredContent']
    try:
        init=await call("initialize",dict(protocolVersion="2025-11-25",capabilities={},
                    clientInfo=dict(name='amberline-local',version='1.0')))
        assert init['serverInfo']['name']=='knolo'
        await call('notifications/initialized',{},True)
        verified=(await tool('knolo_verify',imageId='skills'))['results'][0]
        assert verified['valid'] and verified['stateRoot']==pin['stateRoot']
        search=await tool('knolo_search',query='amberline',imageIds=['skills'])
        assert len(search['hits'])==2, str(search)[:340]
        docs=[]
        for hit in search['hits']:
            assert hit['stateRoot']==pin['stateRoot']
            result=await tool('knolo_get',imageId='skills',objectId=hit['objectId'],stateRoot=hit['stateRoot'])
            location,separator,source=result['content'].partition('\n\n')
            assert separator and location.startswith('source: skills/') and '\nlocator: lines ' in location
            docs.append(source.strip())
        assert get(here/'guide.md').strip() in docs, repr([x[:115] for x in docs])
        ledger,=[d for d in docs if d.startswith('# Amberline release log')]
        return search['receipts'][0]['receiptId'],ledger.split('\n\n',1)[1]
    finally:
        session.stdin.close()
        try:await asyncio.wait_for(session.wait(),3)
        except asyncio.TimeoutError:
            session.terminate()
            await session.wait()
def produce(root,edition):
    src,pin=build(root/(edition+'-writer'),edition)
    reader=root/(edition+'-reader')
    mount(reader,src,pin)
    qr,events=asyncio.run(query(reader,pin))
    assert events==get(here/(edition+'.tsv')).strip()
    decision=decide(events)
    print(edition,decision,flush=True)
    run(reader,'cli','receipt','export',qr,'--config','mount.json','--out','receipt.json')
    for action in ('verify','cite'):
        evidence=run(reader,'cli','receipt',action,'receipt.json','--pack','skills.v5')
        save(reader/(action+'.json'),json.loads(evidence))
    save(reader/'pin.json',pin)
    save(reader/'decision.json',decision)
    return reader

editions=('before','after')
files=['skills.v5','policy.json','receipt.json','pin.json','decision.json','verify.json','cite.json']
def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()
def load(path):
    return json.loads(get(path))
def validate(folder,label):
    pin=load(folder/'pin.json')
    assert digest(folder/'skills.v5')==pin['sha256']
    bundle=load(folder/'receipt.json')
    assert bundle['policy']==load(folder/'policy.json')
    assert bundle['pack']==dict(byteSha256=pin['sha256'],stateRoot=pin['stateRoot'])
    for action in ['verify','cite']:
        actual=json.loads(run(folder,'cli','receipt',action,'receipt.json','--pack','skills.v5'))
        assert actual==load(folder/(action+'.json'))
        if action=='verify':
            assert actual['ok'] is True and actual['integrity']=='record-and-replay'
            assert actual['decision']=='allow' and actual['principal']=='box:reader'
        else:
            assert actual['bundleSha256']=='sha256-'+digest(folder/'receipt.json')
            assert actual['pack']==bundle['pack']
    result=load(folder/'decision.json')
    assert result==decide(get(here/(label+'.tsv')))
    assert result['decision']==('GO' if label=='before' else 'CHECK')
    print(label, 'verify + cite passed for', pin['sha256'][:12], result['decision'])
def cross(sources):
    assert digest(sources[0]/'skills.v5')!=digest(sources[1]/'skills.v5')
    assert load(sources[0]/'pin.json')['stateRoot']!=load(sources[1]/'pin.json')['stateRoot']
    for i,local in enumerate(sources):
        for action in ['verify','cite']:
            reason=run(local,'cli','receipt',action,'receipt.json','--pack',sources[1-i]/'skills.v5',fail=True)
            assert 'digest mismatch' in reason.lower(),reason[:160]
    print('Four mismatched receipt/image pairs rejected by verify and cite.')
def main():
    if not node or not all(b.is_file() for b in bins.values()):raise SystemExit('Install the pinned dependencies first.')
    from test_review import test
    test()
    from argparse import ArgumentParser
    parser=ArgumentParser()
    parser.add_argument('--build',type=Path,help='generate new evidence in a new directory')
    args=parser.parse_args()
    if args.build and args.build.exists():parser.error('choose a new output directory')
    with tempfile.TemporaryDirectory(prefix='amberline-') as scratch:
        root=Path(scratch)
        if args.build:
            sources=[produce(root,label) for label in editions]
        else:
            sources=[]
            for label in editions:
                example=here/'evidence'/label
                home=root/label
                mount(home,example,load(example/'pin.json'))
                for name in files[2:]:shutil.copyfile(example/name,home/name)
                # Compare the public source bytes to the exact content read via MCP.
                _,events=asyncio.run(query(home,load(home/'pin.json')))
                assert events==get(here/(label+'.tsv')).strip()
                sources.append(home)
        for folder,label in zip(sources,editions):validate(folder,label)
        cross(sources)
        if args.build:
            args.build.mkdir(parents=True)
            for label,folder in zip(editions,sources):
                target=args.build/label
                target.mkdir()
                for name in files:shutil.copyfile(folder/name,target/name)

if __name__=="__main__":
    main()
