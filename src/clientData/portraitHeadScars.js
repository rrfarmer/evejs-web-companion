"use strict";

const headScarKey = /^(heroscar(?:0[1-9]|1[0-8]))\/(\1_v[01])$/;

function portraitHeadScarKey(resourcePath) {
  const match = /^scars\/head\/([^/]+)\/types\/([^/]+)\.type$/.exec(resourcePath);
  const key = match && `${match[1]}/${match[2]}`;
  return key && headScarKey.test(key) ? key : null;
}

function portraitHeadScarAsset(model, key) {
  return `/client-assets/portrait-head/${model}/scars/head/${key}.json`;
}

module.exports = { headScarKey, portraitHeadScarKey, portraitHeadScarAsset };
