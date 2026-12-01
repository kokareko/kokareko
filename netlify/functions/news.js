// Kokareko news API: publisher-first photographs, with arc fallback handled by the app.
const BASE = 'https://news.google.com/rss';
const REGION = '?hl=en-IN&gl=IN&ceid=IN:en';

const SEARCHES = {
  'For You': '',
  'India': 'India',
  'Business': 'India business economy markets',
  'Politics': 'India politics parliament government',
  'Sports': 'India sports cricket football',
  'Technology': 'technology India gadgets artificial intelligence',
  'Startups': 'India startups funding entrepreneurs',
  'Entertainment': 'India entertainment cinema celebrities',
  'International': 'world international news',
  'Automobile': 'India automobile cars electric vehicles',
  'Science': 'science research space discoveries',
  'Travel': 'India travel tourism destinations',
  'Miscellaneous': 'India news',
  'Fashion': 'fashion India lifestyle',
  'Education': 'India education schools universities exams',
  'Health & Fitness': 'health fitness India wellness medical'
};

function feedFor(category) {
  if (category === 'For You') return `${BASE}${REGION}`;
  const q = SEARCHES[category] || category;
  return `${BASE}/search?q=${encodeURIComponent(q)}${REGION}`;
}

function decode(s='') {
  let out=String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1');
  const entities={nbsp:' ',amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'};
  for(let i=0;i<3;i++) out=out.replace(/&(#x?[\da-f]+|[a-z]+);/gi,(m,e)=>{
    if(e[0]==='#'){
      const hex=e[1]?.toLowerCase()==='x';
      const n=parseInt(e.slice(hex?2:1),hex?16:10);
      return Number.isFinite(n)&&n>=0&&n<=0x10ffff?String.fromCodePoint(n):' ';
    }
    return entities[e.toLowerCase()]??m;
  });
  return out.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
}

function attrs(tag='') {
  const out={};
  const re=/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m;
  while((m=re.exec(tag))) out[m[1].toLowerCase()]=decode(m[2]??m[3]??m[4]??'');
  return out;
}
function validUrl(value, base) {
  try {
    const u=new URL(String(value||'').trim(),base);
    if(!['http:','https:'].includes(u.protocol)) return '';
    return u.href;
  } catch(_) { return ''; }
}
function genericOrGoogleImage(value) {
  try {
    const u=new URL(value), h=u.hostname.toLowerCase(), p=(u.pathname+' '+u.search).toLowerCase();
    // Google News' generic illustrated cards and logos are not publisher photographs.
    if(h==='news.google.com'||h.endsWith('.google.com')||h==='google.com'||
       h.endsWith('.googleusercontent.com')||h==='googleusercontent.com'||
       h.endsWith('.gstatic.com')||h==='gstatic.com'||h.endsWith('.googleapis.com')) return true;
    if(/logo|favicon|avatar|placeholder|no[-_]?image|default[-_]?image|generic[-_]?image|sprite|icon/i.test(p)) return true;
    return false;
  } catch(_) { return true; }
}
function extractRssImage(block='') {
  // Accept image enclosures only when they are hosted by the publisher/CDN, not Google News.
  const tagRe=/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi;
  let m;
  while((m=tagRe.exec(block))){
    const a=attrs(m[0]);
    const url=validUrl(a.url||a.href);
    if(url&&!genericOrGoogleImage(url)&&(!a.type||a.type.startsWith('image/'))) return url;
  }
  const imgRe=/<img\b[^>]*>/gi;
  while((m=imgRe.exec(block))){
    const a=attrs(m[0]);
    const url=validUrl(a.src||a['data-src']||a['data-original']||a['data-lazy-src']);
    if(url&&!genericOrGoogleImage(url)) return url;
  }
  return '';
}
function getTag(block,name) {
  const safe=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const m=block.match(new RegExp(`<${safe}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${safe}\\s*>`,'i'));
  return m?decode(m[1]):'';
}
function resolveArticleImage(page, finalUrl) {
  const metaRe=/<meta\b[^>]*>/gi;
  let m;
  while((m=metaRe.exec(page))){
    const a=attrs(m[0]);
    const key=(a.property||a.name||a.itemprop||'').toLowerCase();
    if(['og:image','og:image:url','og:image:secure_url','twitter:image','twitter:image:src'].includes(key)){
      const url=validUrl(a.content||a.value,finalUrl);
      if(url&&!genericOrGoogleImage(url)) return url;
    }
  }
  const ldRe=/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while((m=ldRe.exec(page))){
    try{
      const data=JSON.parse(m[1]), nodes=Array.isArray(data)?data:[data];
      for(const node of nodes){
        const image=node?.image;
        const candidates=Array.isArray(image)?image:[image];
        for(const candidate of candidates){
          const raw=typeof candidate==='string'?candidate:(candidate?.url||candidate?.contentUrl);
          const url=validUrl(raw,finalUrl);
          if(url&&!genericOrGoogleImage(url)) return url;
        }
      }
    }catch(_){}
  }
  return '';
}
async function publisherImage(articleUrl) {
  if(!articleUrl) return '';
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),3800);
  try{
    const r=await fetch(articleUrl,{
      redirect:'follow',signal:controller.signal,
      headers:{
        'User-Agent':'Mozilla/5.0 (compatible; KokarekoNews/1.0)',
        'Accept':'text/html,application/xhtml+xml'
      }
    });
    if(!r.ok) return '';
    const finalUrl=r.url||articleUrl;
    const host=new URL(finalUrl).hostname.toLowerCase();
    // If Google did not redirect to the actual publisher, do not use its generic page art.
    if(host==='news.google.com'||host.endsWith('.google.com')) return '';
    const page=(await r.text()).slice(0,900000);
    return resolveArticleImage(page,finalUrl);
  }catch(_){return '';}
  finally{clearTimeout(timer);}
}

exports.handler=async(event)=>{
  const category=(event.queryStringParameters||{}).category||'For You';
  const feed=feedFor(category);
  try{
    const response=await fetch(feed,{
      headers:{'User-Agent':'Mozilla/5.0 (compatible; KokarekoNews/1.0)','Accept':'application/rss+xml, application/xml, text/xml'}
    });
    if(!response.ok) throw new Error(`News feed returned ${response.status}`);
    const xml=await response.text();
    const items=[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(match=>{
      const block=match[1], rawTitle=getTag(block,'title');
      const link=getTag(block,'link'), title=rawTitle.includes(' - ')?rawTitle.slice(0,rawTitle.lastIndexOf(' - ')):rawTitle;
      const source=getTag(block,'source')||(rawTitle.includes(' - ')?rawTitle.split(' - ').pop():'News source');
      return {
        title,description:getTag(block,'description'),link,
        pubDate:getTag(block,'pubDate'),source,category,
        image:extractRssImage(block)
      };
    }).filter(s=>s.title&&s.link);

    const seen=new Set();
    const stories=items.filter(s=>{
      const key=s.title.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
      if(seen.has(key)) return false;
      seen.add(key); return true;
    }).slice(0,35);

    // Resolve publisher Open Graph / structured-data images for stories lacking a usable RSS image.
    // Keep the concurrency and time limit modest for Netlify Functions.
    const candidates=stories.slice(0,10).filter(s=>!s.image);
    let cursor=0;
    const workers=Array.from({length:8},async()=>{
      while(cursor<candidates.length){
        const story=candidates[cursor++];
        story.image=await publisherImage(story.link);
      }
    });
    await Promise.all(workers);

    return {
      statusCode:200,
      headers:{
        'content-type':'application/json; charset=utf-8',
        'cache-control':'public, max-age=120',
        'access-control-allow-origin':'*'
      },
      body:JSON.stringify({category,updatedAt:new Date().toISOString(),stories})
    };
  }catch(error){
    return {
      statusCode:502,
      headers:{'content-type':'application/json; charset=utf-8','access-control-allow-origin':'*'},
      body:JSON.stringify({error:'Unable to load the live news feed right now.',detail:error.message})
    };
  }
};
