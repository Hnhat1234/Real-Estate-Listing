const LABEL_GROUPS = {
  Property: ['Bed', 'Furniture'],
  Room: ['Room', 'Bedroom', 'Loft', 'Bathroom'],
};

function standardizeLabels(names) {
  const found = new Set();
  if (Array.isArray(names)) {
    for (const name of names) {
      if (typeof name === 'string' && name.trim()) found.add(name.trim().toLowerCase());
    }
  }
  const groups = {};
  for (const [group, labels] of Object.entries(LABEL_GROUPS)) {
    groups[group] = labels.filter((label) => found.has(label.toLowerCase()));
  }
  return groups;
}

module.exports = { LABEL_GROUPS, standardizeLabels };
