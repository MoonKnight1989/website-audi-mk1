const express = require('express');
const cors = require('cors');
const axios = require('axios');
const cheerio = require('cheerio');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Utility functions
function normalizeUrl(url) {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = 'https://' + url;
  }
  return url;
}

function getLuminance(r, g, b) {
  const [rs, gs, bs] = [r, g, b].map(c => {
    c = c / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function getContrastRatio(color1, color2) {
  const l1 = getLuminance(color1.r, color1.g, color1.b);
  const l2 = getLuminance(color2.r, color2.g, color2.b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
}

function parseColor(color) {
  if (!color) return null;
  color = color.trim().toLowerCase();

  // Handle hex
  if (color.startsWith('#')) {
    return hexToRgb(color);
  }

  // Handle rgb/rgba
  const rgbMatch = color.match(/rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgbMatch) {
    return { r: parseInt(rgbMatch[1]), g: parseInt(rgbMatch[2]), b: parseInt(rgbMatch[3]) };
  }

  // Common color names
  const colorNames = {
    white: { r: 255, g: 255, b: 255 },
    black: { r: 0, g: 0, b: 0 },
    red: { r: 255, g: 0, b: 0 },
    blue: { r: 0, g: 0, b: 255 },
    green: { r: 0, g: 128, b: 0 },
    gray: { r: 128, g: 128, b: 128 },
    grey: { r: 128, g: 128, b: 128 },
  };

  return colorNames[color] || null;
}

// GTM Container Parser - Detects tools loaded dynamically via Google Tag Manager
async function parseGTMContainer(html, scriptContents) {
  const gtmTools = [];

  // Extract GTM container ID(s) from the page
  const gtmIdPattern = /GTM-[A-Z0-9]+/gi;
  const gtmIds = new Set();

  // Check HTML and script contents for GTM IDs
  const allContent = html + ' ' + scriptContents;
  const matches = allContent.match(gtmIdPattern);
  if (matches) {
    matches.forEach(id => gtmIds.add(id.toUpperCase()));
  }

  if (gtmIds.size === 0) {
    return gtmTools;
  }

  // Fetch and parse each GTM container
  for (const gtmId of gtmIds) {
    try {
      const gtmUrl = `https://www.googletagmanager.com/gtm.js?id=${gtmId}`;
      const response = await axios.get(gtmUrl, {
        timeout: 5000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; WebsiteAuditor/1.0)'
        }
      });

      const containerCode = response.data.toLowerCase();

      // Google Analytics / GA4 - use specific patterns, not generic 'ua-' or 'g-'
      if (containerCode.includes('google-analytics.com') ||
          containerCode.includes('googletagmanager.com/gtag') ||
          containerCode.includes('www.googletagmanager.com/gtag') ||
          containerCode.includes('/gtag/js') ||
          containerCode.includes('analytics.js') ||
          /\bua-\d{4,}-\d+\b/.test(containerCode) ||  // UA-XXXXX-X format
          /\bg-[a-z0-9]{10,}\b/.test(containerCode)) {  // G-XXXXXXXXXX format
        gtmTools.push({ name: 'Google Analytics', confidence: 'high', source: 'GTM' });
      }

      // ActiveCampaign
      if (containerCode.includes('activehosted.com') ||
          containerCode.includes('trackcmp.net') ||
          containerCode.includes('activecampaign') ||
          containerCode.includes('diffuser-cdn.app-us1.com') ||
          containerCode.includes('diffuser.js') ||
          containerCode.includes('vgo(')) {
        gtmTools.push({ name: 'ActiveCampaign', confidence: 'high', source: 'GTM' });
      }

      // LinkedIn Insight Tag
      if (containerCode.includes('snap.licdn.com') ||
          containerCode.includes('linkedin.com/insight') ||
          containerCode.includes('_linkedin_partner_id') ||
          containerCode.includes('lintrk')) {
        gtmTools.push({ name: 'LinkedIn Insight', confidence: 'high', source: 'GTM' });
      }

      // Facebook Pixel
      if (containerCode.includes('connect.facebook.net') ||
          containerCode.includes('facebook.com/tr') ||
          containerCode.includes('fbevents.js') ||
          containerCode.includes('fbq(')) {
        gtmTools.push({ name: 'Facebook Pixel', confidence: 'high', source: 'GTM' });
      }

      // Hotjar
      if (containerCode.includes('hotjar.com') ||
          containerCode.includes('static.hotjar.com') ||
          containerCode.includes('_hjsettings')) {
        gtmTools.push({ name: 'Hotjar', confidence: 'high', source: 'GTM' });
      }

      // Microsoft Clarity
      if (containerCode.includes('clarity.ms')) {
        gtmTools.push({ name: 'Microsoft Clarity', confidence: 'high', source: 'GTM' });
      }

      // HubSpot
      if (containerCode.includes('js.hs-scripts.com') ||
          containerCode.includes('hubspot.com') ||
          containerCode.includes('hs-analytics')) {
        gtmTools.push({ name: 'HubSpot', confidence: 'high', source: 'GTM' });
      }

      // Intercom
      if (containerCode.includes('widget.intercom.io') ||
          containerCode.includes('intercom.com')) {
        gtmTools.push({ name: 'Intercom', confidence: 'high', source: 'GTM' });
      }

      // Drift
      if (containerCode.includes('drift.com') ||
          containerCode.includes('js.driftt.com')) {
        gtmTools.push({ name: 'Drift', confidence: 'high', source: 'GTM' });
      }

      // Mixpanel
      if (containerCode.includes('mixpanel.com') ||
          containerCode.includes('cdn.mxpnl.com')) {
        gtmTools.push({ name: 'Mixpanel', confidence: 'high', source: 'GTM' });
      }

      // Segment
      if (containerCode.includes('segment.com') ||
          containerCode.includes('cdn.segment.com')) {
        gtmTools.push({ name: 'Segment', confidence: 'high', source: 'GTM' });
      }

      // Amplitude
      if (containerCode.includes('amplitude.com') ||
          containerCode.includes('cdn.amplitude.com')) {
        gtmTools.push({ name: 'Amplitude', confidence: 'high', source: 'GTM' });
      }

      // Heap
      if (containerCode.includes('heap.io') ||
          containerCode.includes('heapanalytics.com')) {
        gtmTools.push({ name: 'Heap', confidence: 'high', source: 'GTM' });
      }

      // Crisp
      if (containerCode.includes('crisp.chat') ||
          containerCode.includes('client.crisp.chat')) {
        gtmTools.push({ name: 'Crisp', confidence: 'high', source: 'GTM' });
      }

      // Zendesk
      if (containerCode.includes('zendesk.com') ||
          containerCode.includes('zdassets.com')) {
        gtmTools.push({ name: 'Zendesk', confidence: 'high', source: 'GTM' });
      }

      // Klaviyo
      if (containerCode.includes('klaviyo.com') ||
          containerCode.includes('static.klaviyo.com')) {
        gtmTools.push({ name: 'Klaviyo', confidence: 'high', source: 'GTM' });
      }

      // Mailchimp
      if (containerCode.includes('mailchimp.com') ||
          containerCode.includes('chimpstatic.com')) {
        gtmTools.push({ name: 'Mailchimp', confidence: 'high', source: 'GTM' });
      }

      // ConvertKit
      if (containerCode.includes('convertkit.com') ||
          containerCode.includes('convertkit-mail')) {
        gtmTools.push({ name: 'ConvertKit', confidence: 'high', source: 'GTM' });
      }

      // Stripe
      if (containerCode.includes('js.stripe.com')) {
        gtmTools.push({ name: 'Stripe', confidence: 'high', source: 'GTM' });
      }

      // Pinterest Tag
      if (containerCode.includes('pintrk') ||
          containerCode.includes('s.pinimg.com')) {
        gtmTools.push({ name: 'Pinterest', confidence: 'high', source: 'GTM' });
      }

      // TikTok Pixel
      if (containerCode.includes('tiktok.com') ||
          containerCode.includes('analytics.tiktok.com')) {
        gtmTools.push({ name: 'TikTok Pixel', confidence: 'high', source: 'GTM' });
      }

      // Twitter/X Pixel
      if (containerCode.includes('static.ads-twitter.com') ||
          containerCode.includes('platform.twitter.com')) {
        gtmTools.push({ name: 'Twitter/X Pixel', confidence: 'high', source: 'GTM' });
      }

      // Snapchat Pixel
      if (containerCode.includes('sc-static.net') ||
          containerCode.includes('snaptr')) {
        gtmTools.push({ name: 'Snapchat Pixel', confidence: 'high', source: 'GTM' });
      }

      // PostHog
      if (containerCode.includes('posthog.com') ||
          containerCode.includes('app.posthog.com')) {
        gtmTools.push({ name: 'PostHog', confidence: 'high', source: 'GTM' });
      }

      // FullStory
      if (containerCode.includes('fullstory.com') ||
          containerCode.includes('fs.js')) {
        gtmTools.push({ name: 'FullStory', confidence: 'high', source: 'GTM' });
      }

      // Lucky Orange
      if (containerCode.includes('luckyorange.com')) {
        gtmTools.push({ name: 'Lucky Orange', confidence: 'high', source: 'GTM' });
      }

      // Crazy Egg
      if (containerCode.includes('crazyegg.com')) {
        gtmTools.push({ name: 'Crazy Egg', confidence: 'high', source: 'GTM' });
      }

      // Optimizely
      if (containerCode.includes('optimizely.com') ||
          containerCode.includes('cdn.optimizely.com')) {
        gtmTools.push({ name: 'Optimizely', confidence: 'high', source: 'GTM' });
      }

      // VWO
      if (containerCode.includes('visualwebsiteoptimizer.com') ||
          containerCode.includes('vwo.com')) {
        gtmTools.push({ name: 'VWO', confidence: 'high', source: 'GTM' });
      }

      // Google Ads
      if (containerCode.includes('googleadservices.com') ||
          containerCode.includes('google_conversion') ||
          containerCode.includes('aw-')) {
        gtmTools.push({ name: 'Google Ads', confidence: 'high', source: 'GTM' });
      }

      // Bing Ads
      if (containerCode.includes('bat.bing.com') ||
          containerCode.includes('uetq')) {
        gtmTools.push({ name: 'Bing Ads', confidence: 'high', source: 'GTM' });
      }

    } catch (e) {
      // GTM container fetch failed - continue silently
      console.log(`Failed to fetch GTM container ${gtmId}: ${e.message}`);
    }
  }

  return gtmTools;
}

// Technology Detection Module
async function detectTechnologies($, html, headers) {
  const detected = {
    platform: null,
    gtmContainerId: null,
    categories: {
      'Website Builder': [],
      'CMS': [],
      'JavaScript Framework': [],
      'CSS Framework': [],
      'Analytics': [],
      'Marketing': [],
      'Customer Support': [],
      'E-commerce': [],
      'Hosting': [],
      'CDN': [],
      'Fonts': [],
      'Video': [],
      'Social': [],
      'Payments': [],
      'Other Tools': []
    }
  };

  const htmlLower = html.toLowerCase();
  const allScripts = [];
  const allLinks = [];
  const allMeta = [];

  // Collect all script sources
  $('script').each((i, el) => {
    const src = $(el).attr('src') || '';
    const content = $(el).html() || '';
    allScripts.push({ src: src.toLowerCase(), content: content.toLowerCase() });
  });

  // Collect all link hrefs
  $('link').each((i, el) => {
    const href = $(el).attr('href') || '';
    allLinks.push(href.toLowerCase());
  });

  // Collect meta tags
  $('meta').each((i, el) => {
    const name = $(el).attr('name') || $(el).attr('property') || '';
    const content = $(el).attr('content') || '';
    allMeta.push({ name: name.toLowerCase(), content: content.toLowerCase() });
  });

  const scriptSources = allScripts.map(s => s.src).join(' ');
  const scriptContents = allScripts.map(s => s.content).join(' ');
  const linkHrefs = allLinks.join(' ');

  // ============ WEBSITE BUILDERS / CMS ============

  // Framer
  if (htmlLower.includes('framer.com') || htmlLower.includes('framerusercontent.com') ||
      htmlLower.includes('__framer') || $('[data-framer-component-type]').length > 0) {
    detected.platform = { name: 'Framer', icon: '🎨', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Framer', confidence: 'high' });
  }

  // Webflow
  if (htmlLower.includes('webflow.com') || htmlLower.includes('assets-global.website-files.com') ||
      $('html[data-wf-site]').length > 0 || $('html[data-wf-page]').length > 0 ||
      htmlLower.includes('wf-page') || htmlLower.includes('w-webflow')) {
    detected.platform = { name: 'Webflow', icon: '🔷', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Webflow', confidence: 'high' });
  }

  // Wix
  if (htmlLower.includes('wix.com') || htmlLower.includes('wixstatic.com') ||
      htmlLower.includes('parastorage.com') || htmlLower.includes('_wix')) {
    detected.platform = { name: 'Wix', icon: '✨', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Wix', confidence: 'high' });
  }

  // Squarespace
  if (htmlLower.includes('squarespace.com') || htmlLower.includes('static1.squarespace.com') ||
      htmlLower.includes('sqsp') || $('[data-squarespace-cacheversion]').length > 0) {
    detected.platform = { name: 'Squarespace', icon: '⬛', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Squarespace', confidence: 'high' });
  }

  // WordPress - only detect if we haven't already found a definitive platform
  // and use specific WordPress file patterns, not just the word "wordpress"
  const hasWordPressFiles = htmlLower.includes('/wp-content/') || htmlLower.includes('/wp-includes/') ||
      htmlLower.includes('wp-content/themes/') || htmlLower.includes('wp-content/plugins/');
  const hasWordPressGenerator = $('meta[name="generator"][content*="WordPress"]').length > 0;

  if ((hasWordPressFiles || hasWordPressGenerator) && !detected.platform) {
    detected.platform = { name: 'WordPress', icon: '📝', confidence: 'high' };
    detected.categories['CMS'].push({ name: 'WordPress', confidence: 'high' });
  }

  // Shopify
  if (htmlLower.includes('shopify.com') || htmlLower.includes('cdn.shopify.com') ||
      htmlLower.includes('myshopify.com') || scriptSources.includes('shopify')) {
    if (!detected.platform) {
      detected.platform = { name: 'Shopify', icon: '🛒', confidence: 'high' };
    }
    detected.categories['E-commerce'].push({ name: 'Shopify', confidence: 'high' });
  }

  // Ghost
  if ($('meta[name="generator"][content*="Ghost"]').length > 0 || htmlLower.includes('ghost.io')) {
    if (!detected.platform) detected.platform = { name: 'Ghost', icon: '👻', confidence: 'high' };
    detected.categories['CMS'].push({ name: 'Ghost', confidence: 'high' });
  }

  // Drupal - use specific file patterns, not just the word "drupal"
  const hasDrupalFiles = htmlLower.includes('/sites/default/files/') || htmlLower.includes('/modules/system/') ||
      htmlLower.includes('drupal.js') || htmlLower.includes('/sites/all/');
  const hasDrupalGenerator = $('meta[name="generator"][content*="Drupal"]').length > 0;
  if ((hasDrupalFiles || hasDrupalGenerator) && !detected.platform) {
    detected.platform = { name: 'Drupal', icon: '💧', confidence: 'high' };
    detected.categories['CMS'].push({ name: 'Drupal', confidence: 'high' });
  }

  // Joomla
  if (htmlLower.includes('/media/jui/') || $('meta[name="generator"][content*="Joomla"]').length > 0) {
    if (!detected.platform) detected.platform = { name: 'Joomla', icon: '🟠', confidence: 'high' };
    detected.categories['CMS'].push({ name: 'Joomla', confidence: 'high' });
  }

  // HubSpot CMS
  if (htmlLower.includes('hubspot') || scriptSources.includes('hs-scripts') ||
      scriptSources.includes('hubspot.com')) {
    detected.categories['CMS'].push({ name: 'HubSpot CMS', confidence: 'high' });
    if (!detected.platform) detected.platform = { name: 'HubSpot', icon: '🟠', confidence: 'high' };
  }

  // Carrd
  if (htmlLower.includes('carrd.co') || htmlLower.includes('carrd-assets')) {
    if (!detected.platform) detected.platform = { name: 'Carrd', icon: '📄', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Carrd', confidence: 'high' });
  }

  // Cargo
  if (htmlLower.includes('cargo.site') || htmlLower.includes('cargocollective')) {
    if (!detected.platform) detected.platform = { name: 'Cargo', icon: '📦', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Cargo', confidence: 'high' });
  }

  // Weebly
  if (htmlLower.includes('weebly.com') || htmlLower.includes('editmysite.com')) {
    if (!detected.platform) detected.platform = { name: 'Weebly', icon: '🌐', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Weebly', confidence: 'high' });
  }

  // Duda
  if (htmlLower.includes('duda.co') || htmlLower.includes('dudaone.com')) {
    if (!detected.platform) detected.platform = { name: 'Duda', icon: '🔵', confidence: 'high' };
    detected.categories['Website Builder'].push({ name: 'Duda', confidence: 'high' });
  }

  // ============ JAVASCRIPT FRAMEWORKS ============

  // React
  if (htmlLower.includes('react') || scriptSources.includes('react') ||
      $('[data-reactroot]').length > 0 || htmlLower.includes('__react')) {
    detected.categories['JavaScript Framework'].push({ name: 'React', confidence: 'high' });
  }

  // Next.js
  if (htmlLower.includes('_next') || htmlLower.includes('next/') ||
      $('script#__NEXT_DATA__').length > 0) {
    detected.categories['JavaScript Framework'].push({ name: 'Next.js', confidence: 'high' });
  }

  // Vue.js
  if (scriptSources.includes('vue') || htmlLower.includes('v-cloak') ||
      $('[data-v-]').length > 0 || htmlLower.includes('vue.js')) {
    detected.categories['JavaScript Framework'].push({ name: 'Vue.js', confidence: 'high' });
  }

  // Nuxt.js
  if (htmlLower.includes('__nuxt') || htmlLower.includes('/_nuxt/')) {
    detected.categories['JavaScript Framework'].push({ name: 'Nuxt.js', confidence: 'high' });
  }

  // Angular
  if ($('[ng-app]').length > 0 || $('[ng-controller]').length > 0 ||
      htmlLower.includes('angular') || $('app-root').length > 0) {
    detected.categories['JavaScript Framework'].push({ name: 'Angular', confidence: 'high' });
  }

  // Svelte
  if (htmlLower.includes('svelte') || scriptSources.includes('svelte')) {
    detected.categories['JavaScript Framework'].push({ name: 'Svelte', confidence: 'medium' });
  }

  // jQuery
  if (scriptSources.includes('jquery') || scriptContents.includes('jquery')) {
    detected.categories['JavaScript Framework'].push({ name: 'jQuery', confidence: 'high' });
  }

  // GSAP
  if (scriptSources.includes('gsap') || scriptSources.includes('greensock')) {
    detected.categories['JavaScript Framework'].push({ name: 'GSAP', confidence: 'high' });
  }

  // ============ CSS FRAMEWORKS ============

  // Tailwind CSS
  if (linkHrefs.includes('tailwind') || htmlLower.includes('tailwind') ||
      htmlLower.match(/class="[^"]*\b(flex|grid|p-\d|m-\d|text-\w+|bg-\w+)/)) {
    detected.categories['CSS Framework'].push({ name: 'Tailwind CSS', confidence: 'medium' });
  }

  // Bootstrap
  if (linkHrefs.includes('bootstrap.min.css') || linkHrefs.includes('bootstrap.css') ||
      scriptSources.includes('bootstrap.min.js') || scriptSources.includes('bootstrap.bundle') ||
      htmlLower.includes('bootstrapcdn.com')) {
    detected.categories['CSS Framework'].push({ name: 'Bootstrap', confidence: 'high' });
  }

  // Foundation
  if (linkHrefs.includes('foundation') || scriptSources.includes('foundation')) {
    detected.categories['CSS Framework'].push({ name: 'Foundation', confidence: 'high' });
  }

  // Bulma
  if (linkHrefs.includes('bulma') || htmlLower.includes('bulma.io')) {
    detected.categories['CSS Framework'].push({ name: 'Bulma', confidence: 'high' });
  }

  // ============ ANALYTICS ============

  // Google Analytics / GA4 - be specific to avoid false positives
  const hasGAScript = scriptSources.includes('google-analytics.com') ||
      scriptSources.includes('googletagmanager.com/gtag');
  const hasGACode = scriptContents.includes('gtag(\'config\'') ||
      scriptContents.includes('gtag("config"') ||
      scriptContents.includes('ga(\'create\'') ||
      scriptContents.includes('ga("create"') ||
      /\bua-\d{4,}-\d+\b/i.test(scriptContents) ||  // UA-XXXXX-X format
      /\bg-[a-z0-9]{10,}\b/i.test(scriptContents);   // G-XXXXXXXXXX format

  if (hasGAScript || hasGACode) {
    detected.categories['Analytics'].push({ name: 'Google Analytics', confidence: 'high' });
  }

  // Google Tag Manager
  if (scriptSources.includes('googletagmanager.com/gtm') || scriptContents.includes('gtm.js')) {
    detected.categories['Analytics'].push({ name: 'Google Tag Manager', confidence: 'high' });
  }

  // Hotjar
  if (scriptSources.includes('hotjar.com') || scriptContents.includes('hotjar') ||
      scriptContents.includes('_hjSettings')) {
    detected.categories['Analytics'].push({ name: 'Hotjar', confidence: 'high' });
  }

  // Mixpanel
  if (scriptSources.includes('mixpanel.com') || scriptContents.includes('mixpanel')) {
    detected.categories['Analytics'].push({ name: 'Mixpanel', confidence: 'high' });
  }

  // Segment
  if (scriptSources.includes('segment.com') || scriptContents.includes('analytics.js') ||
      scriptContents.includes('segment')) {
    detected.categories['Analytics'].push({ name: 'Segment', confidence: 'medium' });
  }

  // Heap
  if (scriptSources.includes('heap') || scriptContents.includes('heap.load')) {
    detected.categories['Analytics'].push({ name: 'Heap', confidence: 'high' });
  }

  // Plausible
  if (scriptSources.includes('plausible.io')) {
    detected.categories['Analytics'].push({ name: 'Plausible', confidence: 'high' });
  }

  // Fathom
  if (scriptSources.includes('usefathom.com') || scriptSources.includes('cdn.fathomanalytics.com')) {
    detected.categories['Analytics'].push({ name: 'Fathom', confidence: 'high' });
  }

  // Amplitude
  if (scriptSources.includes('amplitude.com') || scriptContents.includes('amplitude')) {
    detected.categories['Analytics'].push({ name: 'Amplitude', confidence: 'high' });
  }

  // PostHog
  if (scriptSources.includes('posthog') || scriptContents.includes('posthog')) {
    detected.categories['Analytics'].push({ name: 'PostHog', confidence: 'high' });
  }

  // Microsoft Clarity
  if (scriptSources.includes('clarity.ms') || scriptContents.includes('clarity')) {
    detected.categories['Analytics'].push({ name: 'Microsoft Clarity', confidence: 'high' });
  }

  // ============ MARKETING ============

  // Mailchimp - check for actual Mailchimp embeds/scripts, not just mentions
  if (scriptSources.includes('mailchimp.com') || scriptSources.includes('chimpstatic.com') ||
      linkHrefs.includes('mailchimp.com') || htmlLower.includes('mc-embedded-subscribe') ||
      htmlLower.includes('list-manage.com/subscribe')) {
    detected.categories['Marketing'].push({ name: 'Mailchimp', confidence: 'high' });
  }

  // HubSpot
  if (scriptSources.includes('hubspot') || scriptSources.includes('hs-scripts.com') ||
      scriptContents.includes('hubspot')) {
    detected.categories['Marketing'].push({ name: 'HubSpot', confidence: 'high' });
  }

  // Klaviyo - check for actual embeds
  if (scriptSources.includes('klaviyo.com') || scriptSources.includes('static.klaviyo.com') ||
      scriptContents.includes('klaviyo.push') || htmlLower.includes('klaviyo-form')) {
    detected.categories['Marketing'].push({ name: 'Klaviyo', confidence: 'high' });
  }

  // ConvertKit - check for actual embeds
  if (scriptSources.includes('convertkit.com') || scriptSources.includes('ck.page') ||
      htmlLower.includes('formkit-') || htmlLower.includes('data-sv-form')) {
    detected.categories['Marketing'].push({ name: 'ConvertKit', confidence: 'high' });
  }

  // ActiveCampaign - check for actual embeds (including site tracking script)
  if (scriptSources.includes('activehosted.com') || scriptSources.includes('trackcmp.net') ||
      scriptSources.includes('diffuser-cdn.app-us1.com') || scriptSources.includes('diffuser.js') ||
      scriptContents.includes('vgo(') || scriptContents.includes('visitorGlobalObjectAlias') ||
      htmlLower.includes('_acforms') || htmlLower.includes('ac-form-')) {
    detected.categories['Marketing'].push({ name: 'ActiveCampaign', confidence: 'high' });
  }

  // Drift
  if (scriptSources.includes('drift.com') || scriptContents.includes('drift')) {
    detected.categories['Marketing'].push({ name: 'Drift', confidence: 'high' });
  }

  // Intercom
  if (scriptSources.includes('intercom') || scriptContents.includes('intercom') ||
      htmlLower.includes('intercom-container')) {
    detected.categories['Customer Support'].push({ name: 'Intercom', confidence: 'high' });
  }

  // Crisp
  if (scriptSources.includes('crisp.chat') || scriptContents.includes('crisp')) {
    detected.categories['Customer Support'].push({ name: 'Crisp', confidence: 'high' });
  }

  // Zendesk - check for actual widget
  if (scriptSources.includes('zendesk.com') || scriptSources.includes('zdassets.com') ||
      scriptContents.includes('zE(') || htmlLower.includes('ze-snippet')) {
    detected.categories['Customer Support'].push({ name: 'Zendesk', confidence: 'high' });
  }

  // Freshchat/Freshdesk
  if (scriptSources.includes('freshchat') || scriptSources.includes('freshdesk')) {
    detected.categories['Customer Support'].push({ name: 'Freshworks', confidence: 'high' });
  }

  // Tidio - check for actual widget
  if (scriptSources.includes('tidio.co') || scriptSources.includes('widget.tidio') ||
      htmlLower.includes('tidio-chat')) {
    detected.categories['Customer Support'].push({ name: 'Tidio', confidence: 'high' });
  }

  // LiveChat
  if (scriptSources.includes('livechat') || htmlLower.includes('livechatinc')) {
    detected.categories['Customer Support'].push({ name: 'LiveChat', confidence: 'high' });
  }

  // Tawk.to
  if (scriptSources.includes('tawk.to') || scriptContents.includes('tawk')) {
    detected.categories['Customer Support'].push({ name: 'Tawk.to', confidence: 'high' });
  }

  // ============ E-COMMERCE ============

  // WooCommerce
  if (htmlLower.includes('woocommerce') || htmlLower.includes('wc-')) {
    detected.categories['E-commerce'].push({ name: 'WooCommerce', confidence: 'high' });
  }

  // Stripe
  if (scriptSources.includes('stripe.com') || scriptSources.includes('js.stripe.com')) {
    detected.categories['Payments'].push({ name: 'Stripe', confidence: 'high' });
  }

  // PayPal
  if (scriptSources.includes('paypal.com') || scriptSources.includes('paypalobjects.com')) {
    detected.categories['Payments'].push({ name: 'PayPal', confidence: 'high' });
  }

  // Square
  if (scriptSources.includes('squareup.com') || scriptSources.includes('square.com')) {
    detected.categories['Payments'].push({ name: 'Square', confidence: 'high' });
  }

  // Gumroad
  if (scriptSources.includes('gumroad.com') || htmlLower.includes('gumroad')) {
    detected.categories['E-commerce'].push({ name: 'Gumroad', confidence: 'high' });
  }

  // Paddle
  if (scriptSources.includes('paddle.com') || scriptContents.includes('paddle')) {
    detected.categories['Payments'].push({ name: 'Paddle', confidence: 'high' });
  }

  // Lemon Squeezy
  if (scriptSources.includes('lemonsqueezy') || htmlLower.includes('lemonsqueezy')) {
    detected.categories['Payments'].push({ name: 'Lemon Squeezy', confidence: 'high' });
  }

  // ============ HOSTING / CDN ============

  // Vercel
  if (headers && (headers['x-vercel-id'] || headers['server']?.includes('Vercel'))) {
    detected.categories['Hosting'].push({ name: 'Vercel', confidence: 'high' });
  }
  if (htmlLower.includes('vercel.app') || scriptSources.includes('vercel')) {
    detected.categories['Hosting'].push({ name: 'Vercel', confidence: 'medium' });
  }

  // Netlify
  if (headers && headers['server']?.includes('Netlify')) {
    detected.categories['Hosting'].push({ name: 'Netlify', confidence: 'high' });
  }
  if (htmlLower.includes('netlify')) {
    detected.categories['Hosting'].push({ name: 'Netlify', confidence: 'medium' });
  }

  // Cloudflare
  if (headers && (headers['cf-ray'] || headers['server']?.includes('cloudflare'))) {
    detected.categories['CDN'].push({ name: 'Cloudflare', confidence: 'high' });
  }
  if (scriptSources.includes('cloudflare') || linkHrefs.includes('cdnjs.cloudflare.com')) {
    detected.categories['CDN'].push({ name: 'Cloudflare', confidence: 'high' });
  }

  // AWS
  if (headers && headers['server']?.includes('AmazonS3')) {
    detected.categories['Hosting'].push({ name: 'AWS S3', confidence: 'high' });
  }
  if (htmlLower.includes('amazonaws.com') || htmlLower.includes('cloudfront.net')) {
    detected.categories['CDN'].push({ name: 'AWS CloudFront', confidence: 'high' });
  }

  // Fastly
  if (headers && headers['x-served-by']?.includes('cache')) {
    detected.categories['CDN'].push({ name: 'Fastly', confidence: 'medium' });
  }

  // ============ FONTS ============

  // Google Fonts
  if (linkHrefs.includes('fonts.googleapis.com') || linkHrefs.includes('fonts.gstatic.com')) {
    detected.categories['Fonts'].push({ name: 'Google Fonts', confidence: 'high' });
  }

  // Adobe Fonts (Typekit)
  if (linkHrefs.includes('use.typekit.net') || scriptSources.includes('typekit')) {
    detected.categories['Fonts'].push({ name: 'Adobe Fonts', confidence: 'high' });
  }

  // Font Awesome - check for actual Font Awesome resources, not just 'fa-' class prefix
  if (linkHrefs.includes('fontawesome') || linkHrefs.includes('font-awesome') ||
      scriptSources.includes('fontawesome') || htmlLower.includes('fa-brands') ||
      htmlLower.includes('fa-solid') || htmlLower.includes('fa-regular') ||
      htmlLower.includes('fontawesome')) {
    detected.categories['Fonts'].push({ name: 'Font Awesome', confidence: 'high' });
  }

  // ============ VIDEO ============

  // YouTube
  if (htmlLower.includes('youtube.com/embed') || htmlLower.includes('youtube-nocookie.com') ||
      scriptSources.includes('youtube.com')) {
    detected.categories['Video'].push({ name: 'YouTube', confidence: 'high' });
  }

  // Vimeo
  if (htmlLower.includes('player.vimeo.com') || scriptSources.includes('vimeo.com')) {
    detected.categories['Video'].push({ name: 'Vimeo', confidence: 'high' });
  }

  // Wistia
  if (scriptSources.includes('wistia.com') || htmlLower.includes('wistia')) {
    detected.categories['Video'].push({ name: 'Wistia', confidence: 'high' });
  }

  // Loom
  if (htmlLower.includes('loom.com/embed') || htmlLower.includes('loom.com/share')) {
    detected.categories['Video'].push({ name: 'Loom', confidence: 'high' });
  }

  // Supademo
  if (htmlLower.includes('supademo.com') || htmlLower.includes('app.supademo.com/embed')) {
    detected.categories['Video'].push({ name: 'Supademo', confidence: 'high' });
  }

  // ============ SOCIAL ============

  // Facebook Pixel
  if (scriptSources.includes('connect.facebook.net') || scriptContents.includes('fbq(')) {
    detected.categories['Social'].push({ name: 'Facebook Pixel', confidence: 'high' });
  }

  // Twitter/X
  if (scriptSources.includes('platform.twitter.com') || htmlLower.includes('twitter-tweet')) {
    detected.categories['Social'].push({ name: 'Twitter/X', confidence: 'high' });
  }

  // LinkedIn Insight Tag - check for actual tracking pixel, not just social links
  if (scriptSources.includes('snap.licdn.com') || scriptSources.includes('linkedin.com/insight') ||
      scriptContents.includes('_linkedin_partner_id') || scriptContents.includes('lintrk')) {
    detected.categories['Social'].push({ name: 'LinkedIn Insight', confidence: 'high' });
  }

  // Pinterest
  if (scriptSources.includes('pinit.js') || scriptSources.includes('pinterest.com')) {
    detected.categories['Social'].push({ name: 'Pinterest', confidence: 'high' });
  }

  // TikTok
  if (scriptSources.includes('tiktok.com') || scriptContents.includes('tiktok')) {
    detected.categories['Social'].push({ name: 'TikTok Pixel', confidence: 'high' });
  }

  // ============ OTHER TOOLS ============

  // Calendly - check for actual embeds
  if (scriptSources.includes('calendly.com') || scriptSources.includes('assets.calendly.com') ||
      htmlLower.includes('calendly-inline-widget') || htmlLower.includes('data-calendly')) {
    detected.categories['Other Tools'].push({ name: 'Calendly', confidence: 'high' });
  }

  // Cal.com
  if (scriptSources.includes('cal.com') || htmlLower.includes('cal.com')) {
    detected.categories['Other Tools'].push({ name: 'Cal.com', confidence: 'high' });
  }

  // Typeform - check for actual embeds
  if (scriptSources.includes('typeform.com') || scriptSources.includes('embed.typeform.com') ||
      htmlLower.includes('data-tf-') || htmlLower.includes('typeform-embed')) {
    detected.categories['Other Tools'].push({ name: 'Typeform', confidence: 'high' });
  }

  // Tally
  if (scriptSources.includes('tally.so') || htmlLower.includes('tally.so')) {
    detected.categories['Other Tools'].push({ name: 'Tally', confidence: 'high' });
  }

  // Airtable - check for actual embeds
  if (scriptSources.includes('airtable.com') || htmlLower.includes('airtable.com/embed') ||
      htmlLower.includes('data-airtable-')) {
    detected.categories['Other Tools'].push({ name: 'Airtable', confidence: 'high' });
  }

  // Notion
  if (htmlLower.includes('notion.so') || htmlLower.includes('notion.site')) {
    detected.categories['Other Tools'].push({ name: 'Notion', confidence: 'high' });
    if (!detected.platform) detected.platform = { name: 'Notion', icon: '📓', confidence: 'high' };
  }

  // Webflow Apps / Finsweet
  if (scriptSources.includes('finsweet') || htmlLower.includes('fs-')) {
    detected.categories['Other Tools'].push({ name: 'Finsweet Attributes', confidence: 'high' });
  }

  // Memberstack
  if (scriptSources.includes('memberstack') || htmlLower.includes('memberstack')) {
    detected.categories['Other Tools'].push({ name: 'Memberstack', confidence: 'high' });
  }

  // Outseta
  if (scriptSources.includes('outseta') || htmlLower.includes('outseta')) {
    detected.categories['Other Tools'].push({ name: 'Outseta', confidence: 'high' });
  }

  // Sentry
  if (scriptSources.includes('sentry.io') || scriptContents.includes('sentry')) {
    detected.categories['Other Tools'].push({ name: 'Sentry', confidence: 'high' });
  }

  // reCAPTCHA
  if (scriptSources.includes('recaptcha') || scriptSources.includes('grecaptcha')) {
    detected.categories['Other Tools'].push({ name: 'reCAPTCHA', confidence: 'high' });
  }

  // hCaptcha
  if (scriptSources.includes('hcaptcha.com')) {
    detected.categories['Other Tools'].push({ name: 'hCaptcha', confidence: 'high' });
  }

  // Cookie consent tools
  if (scriptSources.includes('cookiebot') || htmlLower.includes('cookiebot')) {
    detected.categories['Other Tools'].push({ name: 'Cookiebot', confidence: 'high' });
  }
  if (scriptSources.includes('onetrust') || htmlLower.includes('onetrust')) {
    detected.categories['Other Tools'].push({ name: 'OneTrust', confidence: 'high' });
  }
  if (htmlLower.includes('cookie') && (htmlLower.includes('consent') || htmlLower.includes('banner'))) {
    detected.categories['Other Tools'].push({ name: 'Cookie Consent', confidence: 'low' });
  }

  // ============ GTM CONTAINER PARSING ============
  // If GTM is detected, fetch and parse the container to find dynamically loaded tools
  const hasGTM = detected.categories['Analytics']?.some(t => t.name === 'Google Tag Manager');

  if (hasGTM) {
    // Extract GTM ID for reference
    const gtmIdMatch = (html + scriptContents).match(/GTM-[A-Z0-9]+/i);
    if (gtmIdMatch) {
      detected.gtmContainerId = gtmIdMatch[0].toUpperCase();
    }

    try {
      const gtmTools = await parseGTMContainer(html, scriptContents);

      // Map GTM-detected tools to their categories
      const categoryMap = {
        'Google Analytics': 'Analytics',
        'ActiveCampaign': 'Marketing',
        'LinkedIn Insight': 'Social',
        'Facebook Pixel': 'Social',
        'Hotjar': 'Analytics',
        'Microsoft Clarity': 'Analytics',
        'HubSpot': 'Marketing',
        'Intercom': 'Customer Support',
        'Drift': 'Marketing',
        'Mixpanel': 'Analytics',
        'Segment': 'Analytics',
        'Amplitude': 'Analytics',
        'Heap': 'Analytics',
        'Crisp': 'Customer Support',
        'Zendesk': 'Customer Support',
        'Klaviyo': 'Marketing',
        'Mailchimp': 'Marketing',
        'ConvertKit': 'Marketing',
        'Stripe': 'Payments',
        'Pinterest': 'Social',
        'TikTok Pixel': 'Social',
        'Twitter/X Pixel': 'Social',
        'Snapchat Pixel': 'Social',
        'PostHog': 'Analytics',
        'FullStory': 'Analytics',
        'Lucky Orange': 'Analytics',
        'Crazy Egg': 'Analytics',
        'Optimizely': 'Analytics',
        'VWO': 'Analytics',
        'Google Ads': 'Marketing',
        'Bing Ads': 'Marketing'
      };

      // Add GTM-detected tools to their categories (avoiding duplicates)
      gtmTools.forEach(tool => {
        const category = categoryMap[tool.name] || 'Other Tools';

        // Ensure category exists
        if (!detected.categories[category]) {
          detected.categories[category] = [];
        }

        // Check if already detected via static analysis
        const alreadyDetected = detected.categories[category].some(t => t.name === tool.name);

        if (!alreadyDetected) {
          detected.categories[category].push(tool);
        }
      });
    } catch (e) {
      // GTM parsing failed - continue with static detection only
      console.log('GTM container parsing failed:', e.message);
    }
  }

  // Clean up empty categories and deduplicate
  Object.keys(detected.categories).forEach(cat => {
    const unique = [];
    const seen = new Set();
    detected.categories[cat].forEach(tech => {
      if (!seen.has(tech.name)) {
        seen.add(tech.name);
        unique.push(tech);
      }
    });
    detected.categories[cat] = unique;
    if (detected.categories[cat].length === 0) {
      delete detected.categories[cat];
    }
  });

  return detected;
}

// SEO Analysis Module
function analyzeSEO($, url, llmsTxtExists, llmsTxtContent) {
  const results = {
    score: 0,
    maxScore: 100,
    details: {}
  };

  // H-Tags Analysis (20 points)
  const hTags = {
    h1: $('h1').length,
    h2: $('h2').length,
    h3: $('h3').length,
    h4: $('h4').length,
    h5: $('h5').length,
    h6: $('h6').length
  };

  let hTagScore = 0;
  const hTagIssues = [];

  if (hTags.h1 === 1) {
    hTagScore += 10;
  } else if (hTags.h1 === 0) {
    hTagIssues.push('Missing H1 tag - critical for SEO');
  } else {
    hTagScore += 3;
    hTagIssues.push(`Multiple H1 tags found (${hTags.h1}) - should have exactly one`);
  }

  if (hTags.h2 > 0) {
    hTagScore += 5;
  } else {
    hTagIssues.push('No H2 tags found - add subheadings for better structure');
  }

  if (hTags.h3 > 0 || hTags.h2 > 2) {
    hTagScore += 5;
  }

  results.details.hTags = {
    score: hTagScore,
    maxScore: 20,
    data: hTags,
    issues: hTagIssues
  };
  results.score += hTagScore;

  // Meta Data Analysis (25 points)
  const title = $('title').text().trim();
  const metaDescription = $('meta[name="description"]').attr('content') || '';
  const metaKeywords = $('meta[name="keywords"]').attr('content') || '';
  const canonical = $('link[rel="canonical"]').attr('href') || '';
  const ogTitle = $('meta[property="og:title"]').attr('content') || '';
  const ogDescription = $('meta[property="og:description"]').attr('content') || '';
  const ogImage = $('meta[property="og:image"]').attr('content') || '';
  const twitterCard = $('meta[name="twitter:card"]').attr('content') || '';

  let metaScore = 0;
  const metaIssues = [];

  if (title) {
    if (title.length >= 30 && title.length <= 60) {
      metaScore += 8;
    } else {
      metaScore += 4;
      metaIssues.push(`Title length (${title.length} chars) should be 30-60 characters`);
    }
  } else {
    metaIssues.push('Missing page title - critical for SEO');
  }

  if (metaDescription) {
    if (metaDescription.length >= 120 && metaDescription.length <= 160) {
      metaScore += 8;
    } else {
      metaScore += 4;
      metaIssues.push(`Meta description length (${metaDescription.length} chars) should be 120-160 characters`);
    }
  } else {
    metaIssues.push('Missing meta description - important for search results');
  }

  if (canonical) metaScore += 3;
  else metaIssues.push('Missing canonical URL');

  if (ogTitle && ogDescription) metaScore += 3;
  else metaIssues.push('Missing Open Graph tags for social sharing');

  if (ogImage) metaScore += 2;
  if (twitterCard) metaScore += 1;

  results.details.metaData = {
    score: metaScore,
    maxScore: 25,
    data: { title, titleLength: title.length, metaDescription, metaDescriptionLength: metaDescription.length, canonical, ogTitle, ogDescription, ogImage, twitterCard },
    issues: metaIssues
  };
  results.score += metaScore;

  // Image Analysis (20 points)
  const images = [];
  let imagesWithAlt = 0;
  let imagesWithoutAlt = 0;

  $('img').each((i, el) => {
    const src = $(el).attr('src') || '';
    const alt = $(el).attr('alt');
    const hasAlt = alt !== undefined && alt.trim() !== '';

    if (hasAlt) imagesWithAlt++;
    else imagesWithoutAlt++;

    images.push({
      src: src.substring(0, 100),
      hasAlt,
      altText: alt || ''
    });
  });

  let imageScore = 0;
  const imageIssues = [];

  const totalImages = images.length;
  if (totalImages > 0) {
    const altPercentage = (imagesWithAlt / totalImages) * 100;
    imageScore = Math.round((altPercentage / 100) * 20);

    if (imagesWithoutAlt > 0) {
      imageIssues.push(`${imagesWithoutAlt} image(s) missing alt text`);
    }
  } else {
    imageScore = 10; // Neutral score if no images
    imageIssues.push('No images found on page');
  }

  results.details.images = {
    score: imageScore,
    maxScore: 20,
    data: { total: totalImages, withAlt: imagesWithAlt, withoutAlt: imagesWithoutAlt, samples: images.slice(0, 5) },
    issues: imageIssues
  };
  results.score += imageScore;

  // Schema Markup Analysis (20 points)
  const schemaScripts = $('script[type="application/ld+json"]');
  const schemas = [];

  schemaScripts.each((i, el) => {
    try {
      const content = $(el).html();
      const parsed = JSON.parse(content);
      schemas.push(parsed['@type'] || 'Unknown');
    } catch (e) {
      // Invalid JSON
    }
  });

  let schemaScore = 0;
  const schemaIssues = [];

  if (schemas.length > 0) {
    schemaScore = Math.min(schemas.length * 5, 20);
  } else {
    schemaIssues.push('No structured data (Schema.org) found - add JSON-LD markup');
  }

  results.details.schema = {
    score: schemaScore,
    maxScore: 20,
    data: { count: schemas.length, types: schemas },
    issues: schemaIssues
  };
  results.score += schemaScore;

  // LLMs.txt Analysis (15 points)
  let llmsScore = 0;
  const llmsIssues = [];

  if (llmsTxtExists) {
    llmsScore = 15;
    if (llmsTxtContent && llmsTxtContent.length < 100) {
      llmsScore = 8;
      llmsIssues.push('llms.txt exists but content is minimal');
    }
  } else {
    llmsIssues.push('No llms.txt file found - consider adding for AI crawler guidance');
  }

  results.details.llmsTxt = {
    score: llmsScore,
    maxScore: 15,
    data: { exists: llmsTxtExists, contentLength: llmsTxtContent ? llmsTxtContent.length : 0 },
    issues: llmsIssues
  };
  results.score += llmsScore;

  return results;
}

// Content Analysis Module
function analyzeContent($) {
  const results = {
    score: 0,
    maxScore: 100,
    details: {}
  };

  // Get all text content
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = bodyText.split(/\s+/).length;

  // Action-oriented language detection (25 points)
  const actionWords = ['get', 'start', 'discover', 'learn', 'try', 'join', 'create', 'build', 'grow', 'achieve', 'transform', 'unlock', 'boost', 'save', 'find', 'explore', 'download', 'sign up', 'subscribe', 'contact'];
  const actionMatches = actionWords.filter(word => bodyText.toLowerCase().includes(word));

  let actionScore = Math.min(actionMatches.length * 3, 25);
  const actionIssues = [];

  if (actionMatches.length < 3) {
    actionIssues.push('Add more action-oriented language to drive engagement');
  }

  results.details.actionLanguage = {
    score: actionScore,
    maxScore: 25,
    data: { found: actionMatches, count: actionMatches.length },
    issues: actionIssues
  };
  results.score += actionScore;

  // Benefit/Outcome focused language (25 points)
  const benefitWords = ['benefit', 'result', 'outcome', 'success', 'improve', 'increase', 'reduce', 'save time', 'save money', 'easier', 'faster', 'better', 'more efficient', 'guaranteed', 'proven', 'trusted', 'reliable', 'free', 'instant', 'exclusive'];
  const benefitMatches = benefitWords.filter(word => bodyText.toLowerCase().includes(word));

  let benefitScore = Math.min(benefitMatches.length * 3, 25);
  const benefitIssues = [];

  if (benefitMatches.length < 3) {
    benefitIssues.push('Focus more on benefits and outcomes for the user');
  }

  results.details.benefitLanguage = {
    score: benefitScore,
    maxScore: 25,
    data: { found: benefitMatches, count: benefitMatches.length },
    issues: benefitIssues
  };
  results.score += benefitScore;

  // Emotional engagement (25 points)
  const emotionWords = ['love', 'amazing', 'incredible', 'powerful', 'exciting', 'confident', 'peace of mind', 'worry-free', 'stress-free', 'happy', 'proud', 'secure', 'comfortable', 'inspired', 'motivated', 'empowered', 'freedom', 'passion', 'dream', 'imagine'];
  const emotionMatches = emotionWords.filter(word => bodyText.toLowerCase().includes(word));

  let emotionScore = Math.min(emotionMatches.length * 4, 25);
  const emotionIssues = [];

  if (emotionMatches.length < 2) {
    emotionIssues.push('Add emotional language to create stronger connection with readers');
  }

  results.details.emotionalEngagement = {
    score: emotionScore,
    maxScore: 25,
    data: { found: emotionMatches, count: emotionMatches.length },
    issues: emotionIssues
  };
  results.score += emotionScore;

  // User-focused language (25 points)
  const youCount = (bodyText.match(/\byou\b|\byour\b|\byou're\b|\byou'll\b/gi) || []).length;
  const weCount = (bodyText.match(/\bwe\b|\bour\b|\bwe're\b|\bwe'll\b/gi) || []).length;

  let userFocusScore = 0;
  const userFocusIssues = [];

  const youRatio = youCount / (wordCount / 100);

  if (youRatio >= 2) {
    userFocusScore = 25;
  } else if (youRatio >= 1) {
    userFocusScore = 18;
  } else if (youRatio >= 0.5) {
    userFocusScore = 12;
    userFocusIssues.push('Increase use of "you" and "your" to speak directly to users');
  } else {
    userFocusScore = 5;
    userFocusIssues.push('Content is not user-focused - use "you" language instead of "we"');
  }

  results.details.userFocus = {
    score: userFocusScore,
    maxScore: 25,
    data: { youCount, weCount, wordCount, youPercentage: youRatio.toFixed(2) },
    issues: userFocusIssues
  };
  results.score += userFocusScore;

  return results;
}

// Micro-copy Analysis Module
function analyzeMicroCopy($) {
  const results = {
    score: 0,
    maxScore: 100,
    details: {}
  };

  // Collect all CTAs
  const ctas = [];
  const buttonTexts = [];

  // Buttons
  $('button, input[type="submit"], input[type="button"], .btn, .button, [role="button"]').each((i, el) => {
    const text = $(el).text().trim() || $(el).val() || '';
    if (text) {
      buttonTexts.push(text.toLowerCase());
      ctas.push({ type: 'button', text });
    }
  });

  // Links that look like CTAs
  $('a').each((i, el) => {
    const text = $(el).text().trim();
    const classes = $(el).attr('class') || '';
    if (classes.includes('btn') || classes.includes('button') || classes.includes('cta')) {
      buttonTexts.push(text.toLowerCase());
      ctas.push({ type: 'link-button', text });
    }
  });

  // Action-led CTA analysis (40 points)
  const strongActionCTAs = ['get started', 'start now', 'try free', 'sign up', 'join now', 'download', 'learn more', 'discover', 'explore', 'claim', 'unlock', 'access'];
  const weakCTAs = ['submit', 'click here', 'click', 'go', 'ok', 'next', 'more', 'here'];

  let strongCount = 0;
  let weakCount = 0;

  buttonTexts.forEach(text => {
    if (strongActionCTAs.some(cta => text.includes(cta))) {
      strongCount++;
    }
    if (weakCTAs.some(cta => text === cta)) {
      weakCount++;
    }
  });

  let actionScore = 0;
  const actionIssues = [];

  if (ctas.length === 0) {
    actionScore = 0;
    actionIssues.push('No clear call-to-action buttons found');
  } else {
    const strongRatio = strongCount / ctas.length;
    actionScore = Math.round(strongRatio * 40);

    if (weakCount > 0) {
      actionIssues.push(`${weakCount} weak CTA(s) found - replace generic text like "Submit" or "Click here"`);
    }
    if (strongCount === 0) {
      actionIssues.push('No strong action-oriented CTAs found - use phrases like "Get Started" or "Try Free"');
    }
  }

  results.details.actionCTAs = {
    score: actionScore,
    maxScore: 40,
    data: { total: ctas.length, strong: strongCount, weak: weakCount, samples: ctas.slice(0, 10) },
    issues: actionIssues
  };
  results.score += actionScore;

  // CTA Consistency (30 points)
  let consistencyScore = 0;
  const consistencyIssues = [];

  const uniqueCTAs = [...new Set(buttonTexts)];

  if (ctas.length <= 1) {
    consistencyScore = 30;
  } else {
    const consistencyRatio = 1 - (uniqueCTAs.length / ctas.length);
    consistencyScore = Math.round(consistencyRatio * 30) + 10;

    if (uniqueCTAs.length > 5) {
      consistencyIssues.push(`Too many different CTA styles (${uniqueCTAs.length}) - maintain consistency`);
    }
  }

  results.details.consistency = {
    score: Math.min(consistencyScore, 30),
    maxScore: 30,
    data: { uniqueCTAs: uniqueCTAs.slice(0, 10), totalUnique: uniqueCTAs.length },
    issues: consistencyIssues
  };
  results.score += Math.min(consistencyScore, 30);

  // CTA Clarity (30 points)
  let clarityScore = 0;
  const clarityIssues = [];

  const clearCTAs = buttonTexts.filter(text => text.length >= 2 && text.length <= 25);

  if (ctas.length === 0) {
    clarityScore = 0;
  } else {
    clarityScore = Math.round((clearCTAs.length / ctas.length) * 30);

    const vagueCTAs = buttonTexts.filter(text => ['more', 'info', 'details', 'here'].includes(text));
    if (vagueCTAs.length > 0) {
      clarityIssues.push('Some CTAs are too vague - be specific about what happens when clicked');
    }
  }

  results.details.clarity = {
    score: clarityScore,
    maxScore: 30,
    data: { clear: clearCTAs.length, total: ctas.length },
    issues: clarityIssues
  };
  results.score += clarityScore;

  return results;
}

// Accessibility Analysis Module
function analyzeAccessibility($, html) {
  const results = {
    score: 0,
    maxScore: 100,
    details: {}
  };

  // Image alt text (25 points) - already covered in SEO but checking for WCAG
  const images = $('img');
  let imagesWithAlt = 0;
  let decorativeImages = 0;

  images.each((i, el) => {
    const alt = $(el).attr('alt');
    if (alt !== undefined) {
      imagesWithAlt++;
      if (alt === '') decorativeImages++; // Empty alt is valid for decorative images
    }
  });

  let altScore = images.length > 0 ? Math.round((imagesWithAlt / images.length) * 25) : 25;
  const altIssues = [];

  if (images.length > 0 && imagesWithAlt < images.length) {
    altIssues.push(`${images.length - imagesWithAlt} image(s) missing alt attribute (WCAG 1.1.1)`);
  }

  results.details.altText = {
    score: altScore,
    maxScore: 25,
    data: { total: images.length, withAlt: imagesWithAlt, decorative: decorativeImages },
    issues: altIssues
  };
  results.score += altScore;

  // Form accessibility (25 points)
  const formInputs = $('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea');
  let labelsFound = 0;

  formInputs.each((i, el) => {
    const id = $(el).attr('id');
    const ariaLabel = $(el).attr('aria-label');
    const ariaLabelledby = $(el).attr('aria-labelledby');
    const hasLabel = id && $(`label[for="${id}"]`).length > 0;

    if (hasLabel || ariaLabel || ariaLabelledby) {
      labelsFound++;
    }
  });

  let formScore = formInputs.length > 0 ? Math.round((labelsFound / formInputs.length) * 25) : 25;
  const formIssues = [];

  if (formInputs.length > 0 && labelsFound < formInputs.length) {
    formIssues.push(`${formInputs.length - labelsFound} form input(s) missing associated labels (WCAG 1.3.1)`);
  }

  results.details.formLabels = {
    score: formScore,
    maxScore: 25,
    data: { totalInputs: formInputs.length, withLabels: labelsFound },
    issues: formIssues
  };
  results.score += formScore;

  // Semantic structure (25 points)
  let semanticScore = 0;
  const semanticIssues = [];

  const hasMain = $('main').length > 0;
  const hasNav = $('nav').length > 0;
  const hasHeader = $('header').length > 0;
  const hasFooter = $('footer').length > 0;
  const hasLang = $('html').attr('lang');

  if (hasMain) semanticScore += 5;
  else semanticIssues.push('Missing <main> landmark (WCAG 1.3.1)');

  if (hasNav) semanticScore += 5;
  else semanticIssues.push('Missing <nav> landmark');

  if (hasHeader) semanticScore += 5;
  if (hasFooter) semanticScore += 5;

  if (hasLang) semanticScore += 5;
  else semanticIssues.push('Missing lang attribute on <html> element (WCAG 3.1.1)');

  results.details.semanticStructure = {
    score: semanticScore,
    maxScore: 25,
    data: { hasMain, hasNav, hasHeader, hasFooter, hasLang: !!hasLang, lang: hasLang || 'not set' },
    issues: semanticIssues
  };
  results.score += semanticScore;

  // Link accessibility (25 points)
  const links = $('a');
  let accessibleLinks = 0;
  const problematicLinks = [];

  links.each((i, el) => {
    const text = $(el).text().trim();
    const ariaLabel = $(el).attr('aria-label');
    const title = $(el).attr('title');
    const href = $(el).attr('href');

    const hasAccessibleName = text || ariaLabel || title;
    const isGeneric = ['click here', 'here', 'read more', 'more', 'link'].includes(text.toLowerCase());

    if (hasAccessibleName && !isGeneric) {
      accessibleLinks++;
    } else if (isGeneric) {
      problematicLinks.push(text);
    }
  });

  let linkScore = links.length > 0 ? Math.round((accessibleLinks / links.length) * 25) : 25;
  const linkIssues = [];

  if (problematicLinks.length > 0) {
    linkIssues.push(`${problematicLinks.length} link(s) with generic text like "click here" - use descriptive text (WCAG 2.4.4)`);
  }

  results.details.linkAccessibility = {
    score: linkScore,
    maxScore: 25,
    data: { total: links.length, accessible: accessibleLinks, genericLinks: [...new Set(problematicLinks)].slice(0, 5) },
    issues: linkIssues
  };
  results.score += linkScore;

  return results;
}

// Main audit endpoint
app.post('/api/audit', async (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({ error: 'URL is required' });
  }

  try {
    const normalizedUrl = normalizeUrl(url);
    const baseUrl = new URL(normalizedUrl);

    // Fetch the main page
    const response = await axios.get(normalizedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; WebsiteAuditor/1.0)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      timeout: 15000
    });

    const html = response.data;
    const headers = response.headers;
    const $ = cheerio.load(html);

    // Detect technologies (now async to support GTM container parsing)
    const technologies = await detectTechnologies($, html, headers);

    // Check for llms.txt
    let llmsTxtExists = false;
    let llmsTxtContent = '';

    try {
      const llmsResponse = await axios.get(`${baseUrl.origin}/llms.txt`, { timeout: 5000 });
      llmsTxtExists = true;
      llmsTxtContent = llmsResponse.data;
    } catch (e) {
      // llms.txt doesn't exist
    }

    // Run all analyses
    const seoResults = analyzeSEO($, normalizedUrl, llmsTxtExists, llmsTxtContent);
    const contentResults = analyzeContent($);
    const microCopyResults = analyzeMicroCopy($);
    const accessibilityResults = analyzeAccessibility($, html);

    // Calculate aggregate score
    const totalScore = seoResults.score + contentResults.score + microCopyResults.score + accessibilityResults.score;
    const maxScore = seoResults.maxScore + contentResults.maxScore + microCopyResults.maxScore + accessibilityResults.maxScore;
    const aggregateScore = Math.round((totalScore / maxScore) * 100);

    // Determine grade
    let grade;
    if (aggregateScore >= 90) grade = 'A+';
    else if (aggregateScore >= 80) grade = 'A';
    else if (aggregateScore >= 70) grade = 'B';
    else if (aggregateScore >= 60) grade = 'C';
    else if (aggregateScore >= 50) grade = 'D';
    else grade = 'F';

    res.json({
      url: normalizedUrl,
      aggregateScore,
      grade,
      technologies,
      categories: {
        seo: {
          score: Math.round((seoResults.score / seoResults.maxScore) * 100),
          label: 'SEO Health'
        },
        content: {
          score: Math.round((contentResults.score / contentResults.maxScore) * 100),
          label: 'Content Quality'
        },
        microCopy: {
          score: Math.round((microCopyResults.score / microCopyResults.maxScore) * 100),
          label: 'Micro-Copy'
        },
        accessibility: {
          score: Math.round((accessibilityResults.score / accessibilityResults.maxScore) * 100),
          label: 'Accessibility'
        }
      },
      fullReport: {
        seo: seoResults,
        content: contentResults,
        microCopy: microCopyResults,
        accessibility: accessibilityResults
      }
    });

  } catch (error) {
    console.error('Audit error:', error.message);
    res.status(500).json({
      error: 'Failed to audit website',
      message: error.message
    });
  }
});

// Email capture endpoint (placeholder - integrate with your email service)
app.post('/api/capture-email', (req, res) => {
  const { email, url, score } = req.body;

  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required' });
  }

  // TODO: Integrate with your email service (Mailchimp, ConvertKit, etc.)
  console.log(`Lead captured: ${email} for ${url} (Score: ${score})`);

  res.json({
    success: true,
    message: 'Thank you! Your full report will be sent shortly.'
  });
});

app.listen(PORT, () => {
  console.log(`Website Auditor running on http://localhost:${PORT}`);
});
