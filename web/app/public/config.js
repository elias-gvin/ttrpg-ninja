// Public deployment settings. No secrets. Reload pages to pick up changes.
window.tableConfig = {
  // Optional operator-approved HTTPS endpoints. Put {stream} in each path.
  // Never put credentials here. Requires features.sfu and explicit opt-in.
  sfu: { whip: '', whep: '' },
  // Optional HTTPS project or issue page and plain email address.
  feedback: { url: '', email: '' },
  features: {
    // Off for now: its rules for deleted files, full storage and edits need a decision first.
    peerSync: false,
    browserRecording: false,
    // Requires an explicit share from the optional GM extension.
    musicExtension: true,
    boardAnnotations: true,
    adaptiveBitrate: true,
    liveStreamReconfiguration: true,
    sfu: false,
  },
};
