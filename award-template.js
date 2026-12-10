/* Shared by the grader and awards board so exports carry the exact scorecard. */
window.AwardTemplate = (() => {
  const legacy = { name: 'Standard AF 1206', cycle: 'Local awards', noteRequired: true, groups: [
    { name: 'Duty performance', keys: ['performance'] },
    { name: 'Leadership', keys: ['leadership'] },
    { name: 'Results and impact', keys: ['impact'] },
    { name: 'Whole person', keys: ['wholePerson'] },
  ] };
  const quarterly = { name: 'Quarterly AF 1206', cycle: 'Practice quarter', noteRequired: true, groups: [
    { name: 'Work performance', keys: ['g1s1', 'g1s2', 'g1s3', 'g1s4'] },
  ] };
  const entries = template => template.groups.flatMap(group => group.keys.map((key, index) => [
    key, group.keys.length === 1 ? group.name : `${group.name} · Statement ${index + 1}`, !!group.commentRequired,
  ]));
  function validate(value) {
    const name = value?.name?.trim(), cycle = value?.cycle?.trim();
    if (!name || !cycle || !Array.isArray(value.groups) || !value.groups.length) throw Error('Enter a template name, award cycle, and at least one statement group.');
    const groups = value.groups.map(group => {
      const name = group.name?.trim();
      if (!name || !Array.isArray(group.keys) || !group.keys.length || group.keys.some(key => typeof key !== 'string' || !/^[a-z][a-z0-9]{0,23}$/i.test(key))) {
        throw Error('Each group needs a name and valid statement identifiers.');
      }
      return { name, keys: group.keys, commentRequired: Boolean(group.commentRequired) };
    });
    const keys = groups.flatMap(group => group.keys);
    if (keys.length > 100 || new Set(keys).size !== keys.length || keys.some(key => Object.hasOwn(Object.prototype, key))) throw Error('Use up to 100 distinct statements per award.');
    return { name, cycle, noteRequired: Boolean(value.noteRequired), groups };
  }
  return { legacy, quarterly, entries, validate };
})();
