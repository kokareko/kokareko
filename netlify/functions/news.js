// Kokareko live news feed.
// Uses image metadata supplied by RSS/publishers where available.
// The frontend displays the branded sunrise arc whenever no usable image is available.
const FEEDS = {
  'For You': 'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en',
  'India': 'https://news.google.com/rss/headlines/section/topic/NATION?hl=en-IN&gl=IN&ceid=IN:en',
  'World': 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-IN&gl=IN&ceid=IN:en',
  'Business': 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-IN&gl=IN&ceid=IN:en',
  'Technology': 'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-IN&gl=IN&ceid=IN:en',
  'Sports': 'https://news.google.com/rss/headlines/section/topic/SPORTS?hl=en-IN&gl=IN&ceid=IN:en',
  'Entertainment': 'https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=en-IN&gl=IN&ceid=IN:en'
};

function decode(s='') {
  let out = String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const entities = {'nbsp':' ','amp':'&','quot':'"','apos':"'",'lt':'<','gt':'>'};
  for (let i=0;i<3;i++) out=out.replace(/&(#x?[\da-f]+|[a-z]+);/gi,(m,e)=>{
    if(e[0]==='#') {
      const hex=e[1]?.toLowerCase()==='x';
      const n=parseInt(e.slice(hex?2:1),hex?16:10);
      return Number.isFinite(n)?String.fromCodePoint(Math.min(n,0x10ffff)):' ';
    }
    return entities[e.toLowerCase()] ?? m;
  });
  return out.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
}

function attributes(tagText='') {
  const out={};
  const re=/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m;
  while((m=re.exec(tagText))) out[m[1].toLowerCase()]=decode(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

function validImage(value='') {
  const v=String(value||'').trim().replace(/&amp;/g,'&');
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : '';
}


function isGenericImage(value='') {
  try {
    const u=new URL(value);
    const host=u.hostname.toLowerCase();
    const path=(u.pathname+' '+u.search).toLowerCase();
    if (/(^|\.)((googleusercontent|gstatic)\.com|google\.(com|co\.in)|googleapis\.com)$/.test(host)) return true;
    if (/(logo|favicon|placeholder|no[-_]?image|default[-_]?image|generic[-_]?image|news[-_]?placeholder|fallback)/i.test(path)) return true;
    return false;
  } catch (_) { return true; }
}

function imageUrl(block='') {
  // RSS image tags can put their URL in different attribute orders.
  const tagRe=/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi;
  let m;
  while((m=tagRe.exec(block))) {
    const a=attributes(m[0]);
    const candidate=validImage(a.url || a.href);
    if(candidate && !isGenericImage(candidate)) return candidate;
  }
  // Some Google News RSS items embed an image in description/content HTML.
  const imgRe=/<img\b[^>]*>/gi;
  while((m=imgRe.exec(block))) {
    const a=attributes(m[0]);
    const candidate=validImage(a.src || a['data-src'] || a['data-original'] || a['data-lazy-src']);
    if(candidate && !isGenericImage(candidate)) return candidate;
  }
  return '';
}

function tag(block, name) {
  const safe=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const m=block.match(new RegExp(`<${safe}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${safe}\\s*>`,'i'));
  return m ? decode(m[1]) : '';
}

function metaImage(page='') {
  // Parse meta attributes independent of their order in the HTML.
  const metaRe=/<meta\b[^>]*>/gi;
  let m;
  while((m=metaRe.exec(page))) {
    const a=attributes(m[0]);
    const key=(a.property || a.name || a.itemprop || '').toLowerCase();
    if(['og:image','og:image:url','og:image:secure_url','twitter:image','twitter:image:src'].includes(key)) {
      const candidate=validImage(a.content || a.value);
      if(candidate && !isGenericImage(candidate)) return candidate;
    }
  }
  // A few publishers expose the image in JSON-LD instead of Open Graph metadata.
  const jsonLdRe=/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while((m=jsonLdRe.exec(page))) {
    try {
      const data=JSON.parse(m[1]);
      const nodes=Array.isArray(data)?data:[data];
      for(const node of nodes) {
        const img=node?.image;
        const candidate=validImage(typeof img==='string'?img:(Array.isArray(img)?img[0]:img?.url));
        if(candidate && !isGenericImage(candidate)) return candidate;
      }
    } catch (_) {}
  }
  return '';
}

async function publisherImage(url) {
  if (!url || !/^https?:\/\//i.test(url)) return '';
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),4500);
  try {
    const r=await fetch(url,{
      redirect:'follow',
      signal:controller.signal,
      headers:{
        'User-Agent':'Mozilla/5.0 (compatible; KokarekoNews/1.0; +https://kokareko.com)',
        'Accept':'text/html,application/xhtml+xml'
      }
    });
    if(!r.ok) return '';
    const page=(await r.text()).slice(0,700000);
    return metaImage(page);
  } catch (_) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

exports.handler=async(event)=>{
  const category=(event.queryStringParameters||{}).category||'For You';
  const feed=FEEDS[category]||FEEDS['For You'];
  try {
    const response=await fetch(feed,{
      headers:{'User-Agent':'Mozilla/5.0 (compatible; KokarekoNews/1.0; +https://kokareko.com)','Accept':'application/rss+xml, application/xml, text/xml'}
    });
    if(!response.ok) throw new Error(`News feed returned ${response.status}`);
    const xml=await response.text();

    const items=[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(match=>{
      const block=match[1];
      const rawTitle=tag(block,'title');
      const description=tag(block,'description');
      const link=tag(block,'link');
      const pubDate=tag(block,'pubDate');
      const rssImage=imageUrl(block);
      const source=tag(block,'source')||(rawTitle.includes(' - ')?rawTitle.split(' - ').pop():'News source');
      const title=rawTitle.includes(' - ')?rawTitle.slice(0,rawTitle.lastIndexOf(' - ')):rawTitle;
      return {title,description,link,pubDate,source,category,image:'',rssImage};
    }).filter(item=>item.title&&item.link);

    const seen=new Set();
    const unique=items.filter(item=>{
      const key=item.title.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
      if(seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0,35);

    // Resolve publisher Open Graph images for the first 15 stories.
    // Stories without a usable publisher image deliberately keep image="" so
    // the client renders the Kokareko sunrise-arc fallback.
    const needsImage=unique.slice(0,20);
    let cursor=0;
    const workers=Array.from({length:4},async()=>{
      while(cursor<needsImage.length) {
        const story=needsImage[cursor++];
        story.image=await publisherImage(story.link);
        // Use an RSS image only when it is not a known generic Google/placeholder graphic.
        if(!story.image && story.rssImage && !isGenericImage(story.rssImage)) story.image=story.rssImage;
        delete story.rssImage;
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
      body:JSON.stringify({category,updatedAt:new Date().toISOString(),stories:unique})
    };
  } catch(error) {
    return {
      statusCode:502,
      headers:{'content-type':'application/json; charset=utf-8','access-control-allow-origin':'*'},
      body:JSON.stringify({error:'Unable to load the live news feed right now.',detail:error.message})
    };
  }
};
