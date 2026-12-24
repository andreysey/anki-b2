import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import GradeButtons from './GradeButtons.vue';

describe('GradeButtons.vue', () => {
  it('renders the four grades with keyboard and swipe hints', () => {
    const wrapper = mount(GradeButtons);
    const buttons = wrapper.findAll('button');
    expect(buttons.map((b) => b.find('span').text())).toEqual([
      'AGAIN (1)',
      'HARD (2)',
      'GOOD (3)',
      'EASY (4)'
    ]);
    // Swipe hints (shown on touch screens only) for the two swipe grades
    expect(buttons[0].text()).toContain('Swipe ←');
    expect(buttons[2].text()).toContain('Swipe →');
    expect(buttons[1].text()).not.toContain('Swipe');
    expect(buttons[1].text()).not.toContain('Key'); // the key number is already in the label
  });

  it('uses the visible label as accessible name and explains the grade in the title', () => {
    const again = mount(GradeButtons).findAll('button')[0];
    expect(again.attributes('aria-label')).toBeUndefined();
    expect(again.attributes('title')).toContain('not remembered');
  });

  it('shows when the card comes back', () => {
    const intervals = { again: 0, hard: 1, good: 11, easy: 66 };
    const buttons = mount(GradeButtons, { props: { intervals } }).findAll('button');
    expect(buttons.map((b) => b.text().match(/today|\d+ (days?|months)/)?.[0])).toEqual([
      'today',
      '1 day',
      '11 days',
      '2 months'
    ]);
  });

  it('emits the rating', async () => {
    const wrapper = mount(GradeButtons);
    const buttons = wrapper.findAll('button');
    for (const b of buttons) await b.trigger('click');
    expect(wrapper.emitted('grade')).toEqual([['again'], ['hard'], ['good'], ['easy']]);
  });
});
