"use strict";

// ConversationService.OnStartConversation selects an installed conversation. Keep dialogue,
// portraits, line hints and effects local. The server sends only an ID and a Continue flag.
const id = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const list = value => Array.isArray(value) ? value : [];
const names = value => list(value).filter(v => typeof v === "string" && v.length);
const uniqueIDs = values => [...new Set(values.map(id).filter(Boolean))];

function conversationPresentation(line, agent) {
  const portrait = agent?.imagePath;
  return {
    textID: id(line.text),
    speakerID: id(agent?.name),
    portrait: typeof portrait === "string" && /^res:\/[a-z0-9_./ -]+$/i.test(portrait) && !portrait.includes("..") ? portrait : null,
  };
}

// The soundID table also names music, stop events and ambience. Read only
// voice events used by actual dialogue lines, including numbered Play takes.
function conversationVoice(line, sounds) {
  const name = sounds?.[line?.sound]?.wwiseEvent;
  return typeof name === "string" && /^voc_[a-z0-9_]+_play(?:_[0-9]+)?$/i.test(name) ? name : null;
}

function conversationVoices(rows, sounds) {
  return new Set(Object.values(rows ?? {}).flatMap(row => list(row?.lines).map(line => conversationVoice(line, sounds))).filter(Boolean));
}

async function readGuidedConversation(data, conversationID) {
  if (!id(conversationID)) return null;
  const rows = await data.rows("conversations", [conversationID]);
  const lines = list(rows?.[conversationID]?.lines).filter(line => id(line?.text));
  if (!lines.length) return null;
  // A missing voice bank or highlight table must not silence the text.
  async function lookup(table, values) {
    const keys = uniqueIDs(values);
    return keys.length ? await data.rows(table, keys).catch(() => null) : null;
  }
  const [agents, sounds, effects] = await Promise.all([
    lookup("conversationAgents", lines.map(line => line.agentID)),
    lookup("soundIDs", lines.map(line => line.sound)),
    lookup("uiHighlights", lines.flatMap(line => list(line.uiHighlights))),
  ]);
  return lines.map(line => {
    const highlights = uniqueIDs(list(line.uiHighlights)).flatMap(key => {
      const highlight = effects?.[key];
      if (typeof highlight?.uiElementName !== "string" || !highlight.uiElementName) return [];
      return [{
        element: highlight.uiElementName,
        messageID: id(highlight.message),
        titleID: id(highlight.title),
        seconds: Number.isFinite(highlight.secondsTilFadeout) && highlight.secondsTilFadeout > 0
          ? highlight.secondsTilFadeout : null,
        effects: names(highlight.additionalEffects),
      }];
    });
    return {
      ...conversationPresentation(line, agents?.[line.agentID]),
      sound: conversationVoice(line, sounds),
      hints: list(line.lineHints).flatMap(hint => id(hint?.text) ? [hint.text] : []),
      highlights,
    };
  });
}

module.exports = { readGuidedConversation, conversationPresentation, conversationVoices };
