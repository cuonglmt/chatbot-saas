import {
  normalizeStatus,
  isCompletedStatus,
  isInitialStatus,
  jiraStatusNameFor,
  resolveTransition,
} from './jira-status.util';

describe('jira-status.util', () => {
  describe('normalizeStatus', () => {
    it.each([
      ['To Do', 'to_do'],
      ['open', 'to_do'],
      ['In Progress', 'in_progress'],
      ['INDEV', 'indev'],
      ['Chuyển DEV', 'transfer_dev'],
      ['ON HOLD', 'on_hold'],
      ['waiting_customer', 'on_hold'],
      ['Done', 'done'],
      ['resolved', 'done'],
      ['Close', 'closed'],
      ['escalated', 'escalated'],
    ])('%s -> %s', (raw, canonical) => {
      expect(normalizeStatus(raw)).toBe(canonical);
    });

    it('defaults empty/null to to_do', () => {
      expect(normalizeStatus(null)).toBe('to_do');
      expect(normalizeStatus(undefined)).toBe('to_do');
      expect(normalizeStatus('')).toBe('to_do');
    });

    it('passes unknown values through lowercased', () => {
      expect(normalizeStatus('Some Future Status')).toBe('some future status');
    });
  });

  describe('isCompletedStatus / isInitialStatus', () => {
    it('completed: Done/Close true, others false', () => {
      expect(isCompletedStatus('Done')).toBe(true);
      expect(isCompletedStatus('Close')).toBe(true);
      expect(isCompletedStatus('In Progress')).toBe(false);
      expect(isCompletedStatus('To Do')).toBe(false);
    });

    it('initial: To Do/open true, in-progress false', () => {
      expect(isInitialStatus('To Do')).toBe(true);
      expect(isInitialStatus('open')).toBe(true);
      expect(isInitialStatus('In Progress')).toBe(false);
      expect(isInitialStatus('Done')).toBe(false);
    });
  });

  describe('jiraStatusNameFor', () => {
    it('maps canonical slug to the real Jira workflow name', () => {
      expect(jiraStatusNameFor('to_do')).toBe('To Do');
      expect(jiraStatusNameFor('closed')).toBe('Close');
      expect(jiraStatusNameFor('transfer_dev')).toBe('Chuyển DEV');
    });

    it('returns null for internal-only escalated', () => {
      expect(jiraStatusNameFor('escalated')).toBeNull();
    });
  });

  describe('resolveTransition', () => {
    const transitions = [
      { id: '1', to: { name: 'In Progress' } },
      { id: '2', to: { name: 'Done' } },
    ];

    it('finds a transition by exact target name', () => {
      expect(resolveTransition(transitions, 'in_progress')).toEqual({ id: '1', to: { name: 'In Progress' } });
    });

    it('falls back to canonicalizing the transition target (minor name drift)', () => {
      // target "closed" -> Jira "Close"; a transition whose name canonicalizes to closed still matches
      const drift = [{ id: '9', to: { name: 'CLOSE ' } }];
      expect(resolveTransition(drift, 'closed')).toEqual({ id: '9', to: { name: 'CLOSE ' } });
    });

    it('returns null when the target has no Jira equivalent (escalated)', () => {
      expect(resolveTransition(transitions, 'escalated')).toBeNull();
    });

    it('returns null when no transition leads to the target', () => {
      expect(resolveTransition(transitions, 'on_hold')).toBeNull();
    });
  });
});
