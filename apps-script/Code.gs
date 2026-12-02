/**
 * KOKAREKO — scheduled headline snapshot
 *
 * One GDELT DOC API request per 15-minute scheduled refresh.
 * Readers never call GDELT directly; Cloudflare Pages fetches this cached
 * snapshot and serves the requested category from the saved article list.
 *
 * Initial setup:
 * 1. Run refreshNews() once from the Apps Script editor.
 * 2. Run installRefreshTrigger() once.
 * 3. Deploy as a Web app: Execute as Me; Who has access: Anyone.
 */

const KOKAREKO_CONFIG = {
  endpoint: 'https://api.gdeltproject.org/api/v2/doc/doc',
  maxRecords: 250,
  timeSpan: '7d',
  propertyPrefix: 'KOKAREKO_NEWS_PART_',
  chunkSize: 7500
};

const CATEGORY_PATTERNS = {
  'Business': /\b(business|economy|economic|market|markets|stock|stocks|shares?|finance|financial|bank|banking|RBI|rupee|GDP|trade|corporate|company|companies|earnings|budget|inflation|investment|industry|commerce|funding|merger|acquisition)\b/i,
  'Politics': /\b(politic|parliament|election|poll|minister|government|cabinet|BJP|Congress|Lok Sabha|Rajya Sabha|legislature|president|prime minister|governor|bill|vote|assembly|DMK|TMC|delimitation|policy)\b/i,
  'Sports': /\b(sport|cricket|football|soccer|tennis|badminton|hockey|olympic|IPL|match|tournament|athlete|champion|coach|player|FIFA|BCCI|basketball|Formula One|F1)\b/i,
  'Technology': /\b(technology|tech|artificial intelligence|AI|software|smartphone|cyber|chip|semiconductor|robot|robotics|digital|app|internet|data centre|cloud computing)\b/i,
  'Startups': /\b(startup|start-ups|venture capital|founder|entrepreneur|unicorn|seed round|Series [A-Z]|funding round|incubator)\b/i,
  'Entertainment': /\b(entertainment|cinema|film|movie|Bollywood|Hollywood|actor|actress|singer|music|OTT|streaming|television|celebrity|box office)\b/i,
  'International': /\b(world|international|United States|US |China|Russia|Ukraine|Israel|Iran|Pakistan|Bangladesh|Nepal|Japan|Europe|European Union|NATO|United Nations|foreign affairs|Middle East|Africa|Latin America)\b/i,
  'Automobile': /\b(auto|automobile|automotive|car|cars|vehicle|EV |electric vehicle|motorcycle|bike|motor|SUV|sedan|automaker)\b/i,
  'Science': /\b(science|scientific|research|discovery|climate|space|NASA|ISRO|biology|physics|chemistry|scientist|experiment|study finds)\b/i,
  'Travel': /\b(travel|tourism|tourist|airline|airport|destination|visa|hotel|holiday|vacation|cruise)\b/i,
  'Fashion': /\b(fashion|textile|apparel|clothing|designer|runway|model|beauty|style|luxury brand|couture)\b/i,
  'Education': /\b(education|school|college|university|exam|student|teacher|campus|IIT|NEET|UPSC|CBSE|scholarship)\b/i,
  'Health & Fitness': /\b(health|hospital|disease|medical|doctor|fitness|wellness|nutrition|medicine|healthcare|mental health|public health)\b/i
};

const INDIA_DOMAINS = [
  'pib.gov.in','airnews.gov.in','newsonair.gov.in','ndtv.com',
  'indianexpress.com','thehindu.com','hindustantimes.com','indiatoday.in',
  'timesofindia.indiatimes.com','economictimes.indiatimes.com',
  'business-standard.com','livemint.com','moneycontrol.com',
  'financialexpress.com','deccanherald.com','telegraphindia.com',
  'theprint.in','scroll.in','thewire.in','thequint.com','news18.com',
  'firstpost.com','thefederal.com','newindianexpress.com','barandbench.com',
  'aninews.in','zeenews.india.com','abplive.com','republicworld.com'
];

function refreshNews() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.log('A Kokareko refresh is already running; skipping this trigger.');
    return;
  }

  try {
    const url = new URL(KOKAREKO_CONFIG.endpoint);
    url.searchParams.set(
      'query',
      '(India OR Indian OR business OR economy OR politics OR election OR sports OR cricket OR technology OR startup OR entertainment OR automobile OR science OR travel OR fashion OR education OR health OR world) sourcelang:English'
    );
    url.searchParams.set('mode', 'ArtList');
    url.searchParams.set('format', 'json');
    url.searchParams.set('maxrecords', String(KOKAREKO_CONFIG.maxRecords));
    url.searchParams.set('timespan', KOKAREKO_CONFIG.timeSpan);
    url.searchParams.set('sort', 'DateDesc');

    let response = UrlFetchApp.fetch(url.toString(), {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { Accept: 'application/json' }
    });

    // GDELT asks clients to keep at least five seconds between DOC API requests.
    // Scheduled refreshes run every 15 minutes; this is one safety retry only.
    if (response.getResponseCode() === 429) {
      Utilities.sleep(6000);
      response = UrlFetchApp.fetch(url.toString(), {
        muteHttpExceptions: true,
        followRedirects: true,
        headers: { Accept: 'application/json' }
      });
    }

    if (response.getResponseCode() !== 200) {
      throw new Error('GDELT returned HTTP ' + response.getResponseCode() +
        '. The previous saved news snapshot has been kept.');
    }

    const payload = JSON.parse(response.getContentText());
    const rawArticles = Array.isArray(payload.articles) ? payload.articles : [];
    if (!rawArticles.length) {
      throw new Error('GDELT returned no articles. The previous snapshot has been kept.');
    }

    const stories = [];
    const seen = {};
    rawArticles.forEach(function(article) {
      const link = safeArticleUrl_(article.url);
      const title = decodeEntities_(article.title || '').replace(/\s+/g, ' ').trim();
      if (!link || !title || seen[link] || !isHttpUrl_(link)) return;
      seen[link] = true;

      const domain = String(article.domain || hostname_(link)).toLowerCase();
      const date = gdeltDateToIso_(article.seendate);

      stories.push({
        title: title,
        description: '',
        link: link,
        pubDate: date,
        source: domain.replace(/^www\./, ''),
        sourceCountry: String(article.sourcecountry || ''),
        category: 'For You',
        image: ''
      });
    });

    if (!stories.length) {
      throw new Error('No usable publisher URLs were found. The previous snapshot has been kept.');
    }

    const snapshot = {
      updatedAt: new Date().toISOString(),
      provider: 'GDELT DOC API',
      attribution: 'News discovery data provided by the GDELT Project',
      stories: stories.slice(0, KOKAREKO_CONFIG.maxRecords)
    };

    writeSnapshot_(snapshot);
    console.log('Kokareko refreshed: ' + snapshot.stories.length + ' headlines.');
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  const category = (e && e.parameter && e.parameter.category) || 'For You';
  const snapshot = readSnapshot_();

  if (!snapshot || !Array.isArray(snapshot.stories) || !snapshot.stories.length) {
    return jsonOutput_({
      error: 'News snapshot is not ready yet. Run refreshNews() once in the Apps Script editor.',
      stories: []
    });
  }

  const filtered = filterCategory_(snapshot.stories, category).slice(0, 35);
  const stories = filtered.map(function(story) {
    return Object.assign({}, story, { category: category });
  });

  return jsonOutput_({
    category: category,
    updatedAt: snapshot.updatedAt,
    provider: snapshot.provider,
    attribution: snapshot.attribution,
    stories: stories
  });
}

function installRefreshTrigger() {
  // Remove duplicate triggers for this same function before installing one.
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === 'refreshNews') {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  ScriptApp.newTrigger('refreshNews')
    .timeBased()
    .everyMinutes(15)
    .create();

  console.log('Kokareko news refresh trigger installed: every 15 minutes.');
}

function filterCategory_(stories, category) {
  if (category === 'For You') return stories;

  if (category === 'India') {
    return stories.filter(isIndiaStory_);
  }

  if (category === 'International') {
    const international = stories.filter(function(story) {
      return CATEGORY_PATTERNS.International.test(story.title) && !isIndiaStory_(story);
    });
    return international.length ? international : stories.filter(function(story) {
      return !isIndiaStory_(story);
    });
  }

  if (category === 'Miscellaneous') {
    return stories.filter(function(story) {
      if (isIndiaStory_(story)) return false;
      return !Object.keys(CATEGORY_PATTERNS).some(function(name) {
        return name !== 'International' && CATEGORY_PATTERNS[name].test(story.title);
      });
    });
  }

  const pattern = CATEGORY_PATTERNS[category];
  if (!pattern) return [];
  return stories.filter(function(story) { return pattern.test(story.title); });
}

function isIndiaStory_(story) {
  const country = String(story.sourceCountry || '').toLowerCase();
  if (country === 'india' || country === 'in') return true;

  const domain = String(story.source || '').toLowerCase().replace(/^www\./, '');
  if (INDIA_DOMAINS.some(function(d) { return domain === d || domain.endsWith('.' + d); })) {
    return true;
  }

  return /\b(india|indian|delhi|mumbai|bengaluru|bangalore|chennai|kolkata|hyderabad|pune|ahmedabad|lucknow|jaipur|kerala|tamil nadu|karnataka|maharashtra)\b/i.test(story.title);
}

function writeSnapshot_(snapshot) {
  const props = PropertiesService.getScriptProperties();
  const json = JSON.stringify(snapshot);
  const chunkSize = KOKAREKO_CONFIG.chunkSize;
  const chunks = [];

  for (let i = 0; i < json.length; i += chunkSize) {
    chunks.push(json.substring(i, i + chunkSize));
  }

  const oldCount = Number(props.getProperty('KOKAREKO_NEWS_PART_COUNT') || 0);
  const updates = {
    KOKAREKO_NEWS_UPDATED_AT: snapshot.updatedAt,
    KOKAREKO_NEWS_PART_COUNT: String(chunks.length)
  };
  chunks.forEach(function(chunk, index) {
    updates[KOKAREKO_CONFIG.propertyPrefix + index] = chunk;
  });
  props.setProperties(updates, false);

  // Remove surplus chunks left by a larger previous snapshot.
  for (let i = chunks.length; i < oldCount; i++) {
    props.deleteProperty(KOKAREKO_CONFIG.propertyPrefix + i);
  }
}

function readSnapshot_() {
  const props = PropertiesService.getScriptProperties();
  const count = Number(props.getProperty('KOKAREKO_NEWS_PART_COUNT') || 0);
  if (!count) return null;

  let json = '';
  for (let i = 0; i < count; i++) {
    const part = props.getProperty(KOKAREKO_CONFIG.propertyPrefix + i);
    if (part === null) return null;
    json += part;
  }

  try {
    return JSON.parse(json);
  } catch (error) {
    console.error('Saved Kokareko snapshot could not be parsed: ' + error);
    return null;
  }
}

function jsonOutput_(object) {
  return ContentService.createTextOutput(JSON.stringify(object))
    .setMimeType(ContentService.MimeType.JSON);
}

function gdeltDateToIso_(value) {
  const text = String(value || '');
  const m = text.match(/^(\d{4})(\d{2})(\d{2})T?(\d{2})(\d{2})(\d{2})Z?$/);
  if (!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString();
}

function decodeEntities_(value) {
  return String(value).replace(/&(#x?[0-9a-f]+|amp|quot|apos|lt|gt|nbsp);/gi, function(full, entity) {
    const e = entity.toLowerCase();
    if (e === 'amp') return '&';
    if (e === 'quot') return '"';
    if (e === 'apos') return "'";
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'nbsp') return ' ';
    if (e.indexOf('#x') === 0) {
      const n = parseInt(e.substring(2), 16);
      return Number.isFinite(n) ? String.fromCodePoint(Math.min(n, 0x10ffff)) : full;
    }
    if (e.indexOf('#') === 0) {
      const n = parseInt(e.substring(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(Math.min(n, 0x10ffff)) : full;
    }
    return full;
  });
}

function safeArticleUrl_(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.toString();
  } catch (error) {
    return '';
  }
}

function isHttpUrl_(value) {
  return /^https?:\/\//i.test(String(value || ''));
}

function hostname_(url) {
  try { return new URL(url).hostname; } catch (error) { return 'Original publisher'; }
}
