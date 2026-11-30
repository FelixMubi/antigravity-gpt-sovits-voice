"""Small local portraits with bundled files and attributed public sources."""
import argparse
import base64
import concurrent.futures
import io
import json
import contextlib
from pathlib import Path
import subprocess
import sys
import time
import urllib.parse

from PIL import Image, ImageOps
try:
    import pillow_avif  # Optional decoder for rebuilding AVIF source thumbnails with older Pillow.
except ImportError:
    pass
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import atomic_bytes, atomic_json, read_json
from platform_runtime import child_options, executable, lock_file, unlock_file

HOSTS = {
    'wiki.biligame.com', 'patchwiki.biligame.com', 'prts.wiki', 'media.prts.wiki',
    'schaledb.com', 'bestdori.com', 'atri-mdm.com',
    'static.dotgg.gg', 't.vndb.org', 'shared.akamai.steamstatic.com',
}


def check_url(url):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or parsed.hostname not in HOSTS or parsed.port not in (None,443) or parsed.username:
        raise ValueError('Unexpected portrait host')


def download(url, limit=1_000_000):
    check_url(url)
    parsed=urllib.parse.urlsplit(url)
    referer=f'https://{parsed.hostname}/'
    # No redirects are followed here; every asset comes from a checked host.
    result=subprocess.run([str(executable(Path(sys.executable).parent, 'curl')),'--silent','--show-error','--fail','--max-time','12','--max-filesize',str(limit),'--proto','=https','--referer',referer,'--',url],capture_output=True,timeout=15,**child_options())
    if result.returncode:raise ValueError('Portrait download unavailable')
    data=result.stdout
    if len(data)>limit: raise ValueError('Portrait response too large')
    return data


def api(wiki='blhx',**query):
    if wiki not in ('blhx','nikke'):raise ValueError('Unsupported portrait wiki')
    url=f'https://wiki.biligame.com/{wiki}/api.php?'+urllib.parse.urlencode({'action':'query','format':'json','formatversion':'2','redirects':'1',**query})
    return json.loads(download(url))


def small_portrait(data, focus=(.5,.5), crop=None):
    with Image.open(io.BytesIO(data)) as image:
        if image.width*image.height>20_000_000: raise ValueError('Portrait is too large')
        if crop:
            left,top,right,bottom=crop
            image=image.crop((round(left*image.width),round(top*image.height),
                              round(right*image.width),round(bottom*image.height)))
        image=ImageOps.fit(image.convert('RGBA'),(96,96),method=Image.Resampling.LANCZOS,centering=focus)
        for quality in (70,60,50,40):
            result=io.BytesIO();image.save(result,format='WEBP',quality=quality,method=6)
            if result.tell()<=8192:return result.getvalue()
    raise ValueError('Portrait exceeds the cache budget')


class Portraits:
    def __init__(self,project):
        self.project=Path(project).resolve();self.root=self.project/'.runtime/portraits';self.root.mkdir(parents=True,exist_ok=True,mode=0o700)
        self.roles=read_json(self.project/'assets/character-portraits/index.json',{}).get('roles',{})
        self.database=self.root/'queue.json'

    @contextlib.contextmanager
    def locked(self):
        with (self.root/'queue.lock').open('a+b') as handle:
            lock_file(handle)
            try:
                yield
            finally:
                unlock_file(handle)

    def cached(self,id_):
        for file in (self.root/(id_+'.webp'), self.project/'assets/character-portraits'/(id_+'.webp')):
            if not file.is_file() or file.is_symlink():continue
            data=file.read_bytes()
            if len(data)<=8192 and data[:4]==b'RIFF' and data[8:12]==b'WEBP':return data
        return None

    def get(self,ids):
        if not isinstance(ids,list) or len(ids)>24 or any(not isinstance(x,str) or len(x)>80 for x in ids):raise ValueError('头像请求无效')
        assets={};pending=[];missing=[]
        with self.locked():
            state=read_json(self.database,{})
            for id_ in dict.fromkeys(ids):
                if id_ not in self.roles:missing.append(id_);continue
                data=self.cached(id_)
                if data:assets[id_]='data:image/webp;base64,'+base64.b64encode(data).decode();continue
                if not self.roles[id_].get('source') and self.roles[id_]['provider']!='bwiki':missing.append(id_);continue
                prior=state.get(id_,{})
                if prior.get('retryAt',0)>time.time():missing.append(id_);continue
                if prior.get('status') not in ('queued','running'):state[id_]={'status':'queued'}
                pending.append(id_)
            atomic_json(self.database,state)
        if pending:
            subprocess.Popen([sys.executable,__file__,'--project',str(self.project),'worker'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,close_fds=True,**child_options())
        return {'assets':assets,'pending':pending,'missing':missing}

    def resolve(self,items):
        urls={id_: role['source'] for id_,role in items if role.get('source')}
        unresolved=[(id_,role) for id_,role in items if id_ not in urls and role.get('provider')=='bwiki']
        for wiki in sorted(set(r.get('wiki','blhx') for _,r in unresolved)):
            urls.update(self.resolve_wiki([(id_,r) for id_,r in unresolved if r.get('wiki','blhx')==wiki],wiki))
        return urls

    def bundle(self,refresh=False):
        """Prepare distributable thumbnails from the checked-in source index."""
        target=self.project/'assets/character-portraits'

        def save(item):
            id_,role=item
            file=target/(id_+'.webp')
            if file.is_symlink():
                return id_,False
            if file.is_file() and not refresh:
                try:
                    with Image.open(file) as image:
                        image.load()
                        if image.format=='WEBP' and image.size==(96,96) and file.stat().st_size<=8192:
                            return id_,True
                except OSError:
                    pass
            try:
                source=role.get('source')
                if not source:
                    return id_,False
                data=small_portrait(download(source),tuple(role.get('focus',(.5,.5))),role.get('crop'))
                atomic_bytes(file,data)
                return id_,True
            except (OSError,ValueError,subprocess.SubprocessError):
                return id_,False

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            outcomes=dict(pool.map(save,self.roles.items()))
        missing=[{'id':id_,'name':role['name'],'game':role['game'],
                  'reason':'download-failed' if role.get('source') else 'source-unavailable'}
                 for id_,role in self.roles.items() if not outcomes[id_]]
        report={'roles':len(self.roles),'cached':sum(outcomes.values()),'missing':missing}
        atomic_json(target/'coverage.json',report)
        return report

    def resolve_wiki(self,items,wiki):
        by_title={'文件:'+item.get('wikiFile',item['wikiName']+'头像.jpg'):id_ for id_,item in items}
        result=api(wiki=wiki,titles='|'.join(by_title),prop='imageinfo',iiprop='url',iiurlwidth='96')
        redirects={r['to']:r['from'] for r in result.get('query',{}).get('redirects',[])}
        urls={}
        for page in result.get('query',{}).get('pages',[]):
            title=page['title'];id_=by_title.get(title) or by_title.get(redirects.get(title))
            info=page.get('imageinfo',[{}])[0]
            if id_ and info.get('thumburl'):urls[id_]=info['thumburl']
        # Page redirects handle CN aliases such as 信浓 / 鵗.
        absent=[(id_,r) for id_,r in items if id_ not in urls]
        if absent:
            pages=api(wiki=wiki,titles='|'.join(r['wikiName'] for _,r in absent),prop='images',imlimit='max').get('query',{})
            alias={r['to']:r['from'] for r in pages.get('redirects',[])}
            page_ids={r['wikiName']:id_ for id_,r in absent};chosen={}
            for page in pages.get('pages',[]):
                original=alias.get(page['title'],page['title']);id_=page_ids.get(original)
                if not id_:continue
                images={i['title'] for i in page.get('images',[])}
                for name in (original,page['title']):
                    title='文件:'+name+'头像.jpg'
                    if title in images:chosen[title]=id_;break
            if chosen:
                for page in api(wiki=wiki,titles='|'.join(chosen),prop='imageinfo',iiprop='url',iiurlwidth='96').get('query',{}).get('pages',[]):
                    info=page.get('imageinfo',[{}])[0]
                    if page['title'] in chosen and info.get('thumburl'):urls[chosen[page['title']]]=info['thumburl']
        return urls

    def worker(self):
        with (self.root/'worker.lock').open('a+b') as handle:
            try:lock_file(handle,blocking=False)
            except BlockingIOError:return
            with self.locked():
                state=read_json(self.database,{})
                for value in state.values():
                    if value.get('status')=='running':value['status']='queued'
                atomic_json(self.database,state)
            while True:
                with self.locked():
                    state=read_json(self.database,{})
                    ids=[id_ for id_,s in state.items() if s.get('status')=='queued'][:12]
                    if not ids:unlock_file(handle);return
                    for id_ in ids:state[id_]={'status':'running'}
                    atomic_json(self.database,state)
                try:urls=self.resolve([(i,self.roles[i]) for i in ids])
                except Exception:urls={}
                def save(id_):
                    try:
                        if id_ not in urls:raise ValueError('No verified portrait')
                        role=self.roles[id_]
                        data=small_portrait(download(urls[id_]),tuple(role.get('focus',(.5,.5))),role.get('crop'));atomic_bytes(self.root/(id_+'.webp'),data)
                        page=role.get('sourcePage') or 'https://wiki.biligame.com/'+role.get('wiki','blhx')+'/'+urllib.parse.quote(role['wikiName'])
                        atomic_json(self.root/(id_+'.json'),{'name':role['name'],'source':urls[id_],'wiki':page,'bytes':len(data)})
                        return id_,True
                    except Exception:return id_,False
                with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:outcomes=list(pool.map(save,ids))
                with self.locked():
                    state=read_json(self.database,{})
                    for id_,ok in outcomes:state[id_]={'status':'ready' if ok else 'missing','retryAt':0 if ok else time.time()+3600}
                    atomic_json(self.database,state)


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--project',required=True);parser.add_argument('--refresh',action='store_true');parser.add_argument('operation',choices=['get','worker','cache']);args=parser.parse_args()
    try:
        portraits=Portraits(args.project)
        if args.operation=='worker':portraits.worker()
        elif args.operation=='cache':
            report=portraits.bundle(refresh=args.refresh)
            print(json.dumps({'roles':report['roles'],'cached':report['cached'],'missing':len(report['missing'])}))
        else:print(json.dumps(portraits.get(json.loads(sys.stdin.read(65537) or '{}').get('ids',[]))))
    except Exception as error:
        if args.operation!='worker':print(json.dumps({'error':'头像暂时不可用，请稍后刷新'}));sys.exit(1)
