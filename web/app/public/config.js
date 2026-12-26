// Public deployment settings. No secrets. Reload pages to pick up changes.
window.tableConfig = {
  // Optional operator-approved HTTPS endpoints. Put {stream} in each path.
  // Never put credentials here. Requires features.sfu and explicit opt-in.
  sfu: { whip: '', whep: '' },
  // Optional HTTPS project or issue page and plain email address.
  feedback: { url: '', email: '' },
  features: {
    // Permanent players' files are copied to the GM's game folder while both are at the table.
    backup: true,
    // Deletes what the former peer sync left in each browser: copies of other people's files.
    // Switch on one release after the backup is published, when every player has sat down once
    // and the GM's folder holds their files. It cannot be undone.
    removeOldCopies: false,
    browserRecording: false,
    // Requires an explicit share from the optional GM extension.
    musicExtension: true,
    boardAnnotations: true,
    adaptiveBitrate: true,
    liveStreamReconfiguration: true,
    sfu: false,
  },
};
