// Kokareko live news feed: RSS headlines with publisher links and available publisher image metadata.
// Only headline/description metadata is returned; full publisher articles are not republished.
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
  let out = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const entities = {'nbsp':' ','amp':'&','quot':'"','apos':"'",'lt':'<','gt':'>'};
  for (let i=0;i<3;i++) out=out.replace(/&(#x?[\da-f]+|[a-z]+);/gi,(m,e)=>{
    if(e[0]==='#') { const hex=e[1]?.toLowerCase()==='x'; const n=parseInt(e.slice(hex?2:1),hex?16:10); return Number.isFinite(n)?String.fromCodePoint(Math.min(n,0x10ffff)):' '; }
    return entities[e.toLowerCase()] ?? m;
  });
  return out.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
}
function imageUrl(block) {
  const patterns = [
    /<media:content[^>]+url=["']([^"']+)["']/i,
    /<media:thumbnail[^>]+url=["']([^"']+)["']/i,
    /<enclosure[^>]+url=["']([^"']+)["']/i,
    /<img[^>]+(?:src|data-src)=["']([^"']+)["']/i,
    /<content:encoded[^>]*>[\s\S]*?<img[^>]+src=["']([^"']+)["']/i
  ];
  for (const re of patterns) { const m=block.match(re); if (m && /^https?:\/\//i.test(m[1])) return m[1].replace(/&amp;/g, '&'); }
  return '';
}
function tag(block, name) { const m=block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`,'i')); return m ? decode(m[1]) : ''; }
function metaImage(html) {
  const patterns = [
    /<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image(?::secure_url)?["']/i,
    /<meta[^>]+(?:name|property)=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']twitter:image(?::src)?["']/i
  ];
  for (const re of patterns) { const m=html.match(re); if(m && /^https?:\/\//i.test(m[1])) return m[1].replace(/&amp;/g,'&'); }
  return '';
}
async function publisherImage(url) {
  if (!url || !/^https?:\/\//i.test(url)) return '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const r = await fetch(url, {redirect:'follow', signal:controller.signal, headers:{'User-Agent':'Mozilla/5.0 (compatible; KokarekoNews/1.0; +https://kokareko.com)','Accept':'text/html'} });
    clearTimeout(timer);
    if (!r.ok) return '';
    const html = (await r.text()).slice(0, 350000);
    return metaImage(html);
  } catch (_) { return ''; }
}
exports.handler = async (event) => {
  const category = (event.queryStringParameters || {}).category || 'For You';
  const feed = FEEDS[category] || FEEDS['For You'];
  try {
    const response = await fetch(feed, {headers:{'User-Agent':'KokarekoNews/1.0 (+https://kokareko.com)'}});
    if (!response.ok) throw new Error(`News feed returned ${response.status}`);
    const xml = await response.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(m => {
      const b=m[1], rawTitle=tag(b,'title'), description=tag(b,'description');
      const link=tag(b,'link'), pubDate=tag(b,'pubDate'), image=imageUrl(b);
      const source=tag(b,'source') || (rawTitle.includes(' - ') ? rawTitle.split(' - ').pop() : 'News source');
      const title=rawTitle.includes(' - ') ? rawTitle.slice(0,rawTitle.lastIndexOf(' - ')) : rawTitle;
      return {title,description,link,pubDate,source,category,image};
    }).filter(x=>x.title && x.link);
    const seen=new Set();
    const unique=items.filter(x=>{const k=x.title.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();if(seen.has(k))return false;seen.add(k);return true;}).slice(0,35);
    // Resolve publisher Open Graph images only for the first few stories to keep feed loading responsive.
    await Promise.all(unique.slice(0,12).map(async story=>{ if(!story.image) story.image=await publisherImage(story.link); }));
    return {statusCode:200,headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=300','access-control-allow-origin':'*'},body:JSON.stringify({category,updatedAt:new Date().toISOString(),stories:unique})};
  } catch(e) {
    return {statusCode:502,headers:{'content-type':'application/json; charset=utf-8','access-control-allow-origin':'*'},body:JSON.stringify({error:'Unable to load the live news feed right now.',detail:e.message})};
  }
};
