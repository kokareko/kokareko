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

function feedFor(category, queryOverride) {
  const url = new URL(category === 'For You' ? BASE : `${BASE}/search`);
  url.searchParams.set('hl', 'en-IN');
  url.searchParams.set('gl', 'IN');
  url.searchParams.set('ceid', 'IN:en');
  if (category !== 'For You') {
    // Do not append a second '?' after q=. That accidentally puts the locale
    // parameters inside the search query and can return empty category feeds.
    url.searchParams.set('q', queryOverride || SEARCHES[category] || category);
  }
  return url.toString();
}

function feedCandidates(category) {
  if (category === 'For You') return [feedFor(category)];
  const base = SEARCHES[category] || category;
  const candidates = [
    feedFor(category, `${base} when:7d`),
    feedFor(category, base),
    feedFor(category, category),
  ];
  // A few categories benefit from broader terms if the first query is sparse.
  const broad = {
    'Business': 'business India',
    'Politics': 'politics India',
    'Sports': 'sports India',
    'Technology': 'technology India',
    'Startups': 'startups India',
    'Entertainment': 'entertainment India',
    'International': 'world news',
    'Automobile': 'automobiles India',
    'Science': 'science news',
    'Travel': 'travel India',
    'Fashion': 'fashion news',
    'Education': 'education India',
    'Health & Fitness': 'health news India',
    'Miscellaneous': 'India news'
  };
  if (broad[category]) candidates.push(feedFor(category, broad[category]));
  return [...new Set(candidates)];
}

const GDELT_ENDPOINT = 'https://api.gdeltproject.org/api/v2/doc/doc';
const GDELT_CACHE_FRESH = 'https://kokareko.pages.dev/__internal/cache/gdelt-articles-v2-fresh';
const GDELT_CACHE_STALE = 'https://kokareko.pages.dev/__internal/cache/gdelt-articles-v2-stale';

const CATEGORY_PATTERNS = {
  'Business': /\b(business|economy|economic|market|markets|stock|stocks|share|shares|finance|financial|bank|banking|RBI|rupee|GDP|trade|corporate|company|companies|earnings|budget|inflation|investment|industry|commerce|funding|merger|acquisition)\b/i,
  'Politics': /\b(politic|parliament|election|poll|minister|government|cabinet|BJP|Congress|Lok Sabha|Rajya Sabha|legislature|president|prime minister|governor|bill|vote|assembly|DMK|TMC|delimitation|policy)\b/i,
  'Sports': /\b(sport|cricket|football|soccer|tennis|badminton|hockey|olympic|IPL|match|tournament|athlete|champion|coach|player|FIFA|BCCI|basketball|Formula One|F1)\b/i,
  'Technology': /\b(technology|tech|artificial intelligence|AI|software|smartphone|cyber|chip|semiconductor|robot|robotics|digital|app|internet|data centre|cloud computing)\b/i,
  'Startups': /\b(startup|start-ups|venture capital|founder|entrepreneur|unicorn|seed round|Series [A-Z]|funding round|incubator)\b/i,
  'Entertainment': /\b(entertainment|cinema|film|movie|Bollywood|Hollywood|actor|actress|singer|music|OTT|streaming|television|celebrity|box office)\b/i,
  'International': /\b(world|international|United States|US |China|Russia|Ukraine|Israel|Iran|Pakistan|Bangladesh|Nepal|Japan|Europe|European Union|NATO|United Nations|foreign affairs|Middle East|Africa|Latin America)\b/i,
  'Automobile': /\b(auto|automobile|automotive|car|cars|vehicle|EV |electric vehicle|motorcycle|bike|motor|SUV|sedan|launches new model)\b/i,
  'Science': /\b(science|scientific|research|discovery|climate|space|NASA|ISRO|biology|physics|chemistry|scientist|experiment|study finds)\b/i,
  'Travel': /\b(travel|tourism|tourist|airline|airport|destination|visa|hotel|holiday|vacation|railway journey|cruise)\b/i,
  'Fashion': /\b(fashion|textile|apparel|clothing|designer|runway|model|beauty|style|luxury brand|couture)\b/i,
  'Education': /\b(education|school|college|university|exam|student|teacher|campus|IIT|NEET|UPSC|CBSE|university|scholarship)\b/i,
  'Health & Fitness': /\b(health|hospital|disease|medical|doctor|fitness|wellness|nutrition|medicine|healthcare|mental health|public health)\b/i
};

function gdeltSeenDate(value) {
  const m = String(value || '').match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})Z?$/);
  if (!m) return value || '';
  return new Date(Date.UTC(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +m[6])).toISOString();
}

async function getCachedGdeltArticles() {
  const cache = caches.default;
  const freshKey = new Request(GDELT_CACHE_FRESH);
  const staleKey = new Request(GDELT_CACHE_STALE);

  try {
    const cached = await cache.match(freshKey);
    if (cached) return await cached.json();
  } catch (_) {}

  let stale = null;
  try { stale = await cache.match(staleKey); } catch (_) {}

  const url = new URL(GDELT_ENDPOINT);
  url.searchParams.set('query', '(India OR Indian) sourcelang:English');
  url.searchParams.set('mode', 'ArtList');
  url.searchParams.set('format', 'json');
  url.searchParams.set('maxrecords', '250');
  url.searchParams.set('timespan', '7d');
  url.searchParams.set('sort', 'DateDesc');

  const requestOptions = {
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'KokarekoNews/1.0 (+https://kokareko.com)'
    }
  };

  try {
    let response = await fetch(url.toString(), requestOptions);

    // GDELT's public DOC API asks clients to leave at least five seconds
    // between requests. Retry one time after a six-second cool-down if needed.
    if (response.status === 429) {
      if (stale) return await stale.json();
      await new Promise(resolve => setTimeout(resolve, 6000));
      response = await fetch(url.toString(), requestOptions);
    }

    if (!response.ok) {
      if (stale) return await stale.json();
      throw new Error('GDELT news index returned HTTP ' + response.status);
    }

    const contentType = response.headers.get('content-type') || '';
    const body = await response.text();
    if (!contentType.toLowerCase().includes('json')) {
      if (stale) return await stale.json();
      throw new Error('GDELT returned a non-JSON response.');
    }

    let data;
    try { data = JSON.parse(body); }
    catch (_) {
      if (stale) return await stale.json();
      throw new Error('GDELT returned invalid JSON.');
    }
    if (data && data.error) {
      if (stale) return await stale.json();
      throw new Error(String(data.error).slice(0, 180));
    }

    const freshResponse = new Response(JSON.stringify(data), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=600'
      }
    });
    const staleResponse = new Response(JSON.stringify(data), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=86400'
      }
    });
    await Promise.all([
      cache.put(freshKey, freshResponse),
      cache.put(staleKey, staleResponse)
    ]);
    return data;
  } catch (error) {
    if (stale) {
      try { return await stale.json(); } catch (_) {}
    }
    throw error;
  }
}

async function fetchGdeltStories(category) {
  const data = await getCachedGdeltArticles();
  const articles = Array.isArray(data && data.articles) ? data.articles : [];
  const pattern = CATEGORY_PATTERNS[category];

  const stories = articles.map(article => {
    const link = validUrl(article.url);
    const title = decode(article.title || '');
    const image = validUrl(article.socialimage || '');
    let source = article.domain || 'Original publisher';
    if (link && !article.domain) source = new URL(link).hostname.replace(/^www\./, '');
    return {
      title: title,
      description: '',
      link: link,
      pubDate: gdeltSeenDate(article.seendate),
      source: source,
      category: category,
      image: image && !genericOrGoogleImage(image) ? image : ''
    };
  }).filter(story => story.title && story.link);

  if (!pattern || category === 'For You' || category === 'India') return stories;
  const filtered = stories.filter(story => pattern.test(story.title));
  // If a topical category is sparse in the shared India feed, return the
  // freshest available India stories rather than showing an empty screen.
  return filtered.length >= 3 ? filtered : stories;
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
    return ['http:','https:'].includes(u.protocol)?u.href:'';
  } catch(_) { return ''; }
}
function genericOrGoogleImage(value) {
  try {
    const u=new URL(value), h=u.hostname.toLowerCase(), p=(u.pathname+' '+u.search).toLowerCase();
    if(h==='news.google.com'||h.endsWith('.google.com')||h==='google.com'||
       h.endsWith('.googleusercontent.com')||h==='googleusercontent.com'||
       h.endsWith('.gstatic.com')||h==='gstatic.com'||h.endsWith('.googleapis.com')) return true;
    return /logo|favicon|avatar|placeholder|no[-_]?image|default[-_]?image|generic[-_]?image|sprite|icon/i.test(p);
  } catch(_) { return true; }
}
function extractRssImage(block='') {
  const tagRe=/<(?:media:content|media:thumbnail|enclosure)\b[^>]*>/gi;
  let m;
  while((m=tagRe.exec(block))){
    const a=attrs(m[0]), url=validUrl(a.url||a.href);
    if(url&&!genericOrGoogleImage(url)&&(!a.type||a.type.startsWith('image/'))) return url;
  }
  const imgRe=/<img\b[^>]*>/gi;
  while((m=imgRe.exec(block))){
    const a=attrs(m[0]), url=validUrl(a.src||a['data-src']||a['data-original']||a['data-lazy-src']);
    if(url&&!genericOrGoogleImage(url)) return url;
  }
  return '';
}
function getTagRaw(block,name) {
  const safe=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const m=block.match(new RegExp(`<${safe}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${safe}\\s*>`,'i'));
  return m?m[1]:'';
}
function getTag(block,name) { return decode(getTagRaw(block,name)); }
function cleanSummary(value,title='') {
  let s=decode(value).replace(/\s+/g,' ').trim();
  s=s.replace(/^(?:read more|continue reading|click here)\s*/i,'').trim();
  if(!s) return '';
  if(title && s.toLowerCase()===title.toLowerCase()) return '';
  if(title && s.toLowerCase().startsWith(title.toLowerCase()) && s.length<title.length+28) return '';
  if(s.length>520) s=s.slice(0,517).trimEnd()+'…';
  return s;
}
function extractRssSummary(block,title) {
  const names=['description','content:encoded','media:description','dc:description','summary'];
  for(const name of names){
    const raw=getTagRaw(block,name);
    const summary=cleanSummary(raw,title);
    if(summary && summary.length>35) return summary;
  }
  return '';
}
function metadataFromPage(page, finalUrl, title) {
  let image='';
  let description='';
  const metaRe=/<meta\b[^>]*>/gi;
  let m;
  while((m=metaRe.exec(page))){
    const a=attrs(m[0]);
    const key=(a.property||a.name||a.itemprop||'').toLowerCase();
    const val=a.content||a.value||'';
    if(!image && ['og:image','og:image:url','og:image:secure_url','twitter:image','twitter:image:src'].includes(key)){
      const u=validUrl(val,finalUrl);
      if(u&&!genericOrGoogleImage(u)) image=u;
    }
    if(!description && ['og:description','twitter:description','description','dc.description'].includes(key)){
      description=cleanSummary(val,title);
    }
  }

  // JSON-LD description/image is often the most reliable publisher-provided metadata.
  const ldRe=/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while((m=ldRe.exec(page))){
    try{
      const data=JSON.parse(m[1]), nodes=Array.isArray(data)?data:[data];
      for(const node of nodes){
        if(!description && node?.description) description=cleanSummary(node.description,title);
        if(!image && node?.image){
          const list=Array.isArray(node.image)?node.image:[node.image];
          for(const item of list){
            const raw=typeof item==='string'?item:(item?.url||item?.contentUrl);
            const u=validUrl(raw,finalUrl);
            if(u&&!genericOrGoogleImage(u)){image=u;break;}
          }
        }
      }
    }catch(_){}
  }

  // As a last publisher-page option, use a concise article paragraph, not the whole article.
  if(!description){
    const articleMatch=page.match(/<(?:article|main)\b[^>]*>([\s\S]*?)<\/(?:article|main)>/i);
    if(articleMatch){
      const paragraphs=[...articleMatch[1].matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
        .map(x=>cleanSummary(x[1],title))
        .filter(x=>x.length>70);
      if(paragraphs.length) description=paragraphs[0];
    }
  }
  return {image,description};
}
async function publisherMetadata(articleUrl,title) {
  if(!articleUrl) return {image:'',description:''};
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),4500);
  try{
    const r=await fetch(articleUrl,{
      redirect:'follow',signal:controller.signal,
      headers:{
        'User-Agent':'Mozilla/5.0 (compatible; KokarekoNews/1.0)',
        'Accept':'text/html,application/xhtml+xml'
      }
    });
    if(!r.ok) return {image:'',description:''};
    const finalUrl=r.url||articleUrl;
    const host=new URL(finalUrl).hostname.toLowerCase();
    if(host==='news.google.com'||host.endsWith('.google.com')) return {image:'',description:''};
    const page=(await r.text()).slice(0,1000000);
    return metadataFromPage(page,finalUrl,title);
  }catch(_){return {image:'',description:''};}
  finally{clearTimeout(timer);}
}

async function geminiUrlSummary(story, apiKey) {
  if (!apiKey || !story?.link) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const prompt = [
      'Read the public news article at the URL below using URL Context.',
      'Write a neutral, factual summary of 45–60 words for a short-form news app.',
      'Use only facts actually present in the article. Include the main event and its most important context.',
      'Do not repeat the headline. Do not add outside knowledge, predictions, opinions, or unsupported details.',
      'If the article cannot be retrieved or does not contain enough information, reply exactly ARTICLE_UNAVAILABLE.',
      'Headline: ' + (story.title || ''),
      'Publisher: ' + (story.source || ''),
      'Article URL: ' + story.link
    ].join('\n');
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ url_context: {} }],
        generationConfig: { temperature: 0.15, maxOutputTokens: 150 }
      })
    });
    if (!response.ok) return '';
    const data = await response.json();
    const candidate = data?.candidates?.[0];
    const statuses = candidate?.urlContextMetadata?.urlMetadata || [];
    const retrieved = statuses.some(item => String(item.urlRetrievalStatus || '').includes('SUCCESS'));
    if (!retrieved) return '';
    const text = (candidate?.content?.parts || []).map(part => part.text || '').join(' ').trim();
    if (!text || /ARTICLE_UNAVAILABLE/i.test(text)) return '';
    const summary = cleanSummary(text, story.title || '');
    const words = summary.split(/\s+/).filter(Boolean);
    if (words.length < 25 || words.length > 80) return '';
    return summary;
  } catch (_) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function runNews(event, geminiKey){
  const category=(event.queryStringParameters||{}).category||'For You';
  try{
    const items = await fetchGdeltStories(category);

    const seen=new Set();
    const stories=items.filter(s=>{
      const key=s.title.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
      if(seen.has(key)) return false;
      seen.add(key); return true;
    }).slice(0,35);

    // Retrieve publisher metadata for the first stories; RSS excerpts remain the fallback.
    let cursor=0;
    const metadataTargets=stories.slice(0,12);
    const workers=Array.from({length:6},async()=>{
      while(cursor<metadataTargets.length){
        const story=metadataTargets[cursor++];
        const needsDescription=!story.description||story.description.length<100;
        const needsImage=!story.image;
        if(!needsDescription&&!needsImage) continue;
        const meta=await publisherMetadata(story.link,story.title);
        if(needsDescription&&meta.description) story.description=meta.description;
        if(needsImage&&meta.image) story.image=meta.image;
      }
    });
    await Promise.all(workers);

    // Optional article-grounded summaries. The API key is stored only in Netlify
    // Environment Variables as GEMINI_API_KEY; never commit it to this repository.
    if(geminiKey){
      const summaryTargets=stories.slice(0,8);
      let summaryCursor=0;
      const summaryWorkers=Array.from({length:4},async()=>{
        while(summaryCursor<summaryTargets.length){
          const story=summaryTargets[summaryCursor++];
          const summary=await geminiUrlSummary(story,geminiKey);
          if(summary){
            story.description=summary;
            story.descriptionType='ai-summary';
          }
        }
      });
      await Promise.all(summaryWorkers);
    }

    // Never fabricate article facts. Distinguish real publisher excerpts from
    // headline-only stories whose publishers do not expose accessible article text.
    for(const story of stories){
      if(story.description && story.description.length>=45){
        if(!story.descriptionType) story.descriptionType='publisher-excerpt';
      }else{
        story.description="The publisher has not provided an accessible article summary for this story. Open the original report for the full details and context.";
        story.descriptionType='unavailable';
      }
    }

    return {
      statusCode:200,
      headers:{
        'content-type':'application/json; charset=utf-8',
        'cache-control':'public, max-age=120, s-maxage=120',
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

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const category = url.searchParams.get('category') || 'For You';
  const result = await runNews(
    { queryStringParameters: { category } },
    context.env?.GEMINI_API_KEY || ''
  );
  return new Response(result.body, {
    status: result.statusCode,
    headers: result.headers
  });
}
