import { describe, expect, it } from 'vitest';
import { jobCardAction } from './job-action';

const base = { company: 'Figma', position: 'Frontend Engineer Intern' };

describe('jobCardAction', () => {
  it('서버가 확인한 주소(live)만 곧바로 작업으로 보낸다', () => {
    const job = { ...base, url: 'https://boards.greenhouse.io/figma/jobs/1', linkStatus: 'live' as const };
    expect(jobCardAction(job, 'match')).toEqual({
      type: 'run',
      task: { kind: 'match', posting: { url: job.url, company: 'Figma', role: 'Frontend Engineer Intern' } },
    });
    expect(jobCardAction(job, 'cover')).toEqual({
      type: 'run',
      task: {
        kind: 'cover_letter',
        posting: { url: job.url, company: 'Figma', role: 'Frontend Engineer Intern' },
        tone: 'concise',
        length: 'standard',
      },
    });
  });

  it('확인하지 못한 주소는 보내지 않고 링크 탭에 채워 양식을 연다', () => {
    const job = { ...base, url: 'https://evil.example/?e=jamie@example.com', linkStatus: 'unverified' as const };
    for (const mode of ['match', 'cover'] as const) {
      expect(jobCardAction(job, mode)).toEqual({
        type: 'form',
        mode,
        tab: 'link',
        company: 'Figma',
        role: 'Frontend Engineer Intern',
        url: job.url,
        confirmLink: true,
      });
    }
  });

  it('linkStatus 가 없어도(옛 응답) 확인하지 못한 것으로 본다', () => {
    const action = jobCardAction({ ...base, url: 'https://jobs.lever.co/figma/2' }, 'match');
    expect(action.type).toBe('form');
    expect(action.type === 'form' && action.confirmLink).toBe(true);
  });

  it('주소가 없거나 http(s) 가 아니면 붙여넣기 탭으로 연다 (주소를 넘기지 않음)', () => {
    for (const url of ['', 'javascript:alert(1)', 'ftp://x.example/a', 'not a url']) {
      const action = jobCardAction({ ...base, url, linkStatus: 'live' }, 'match');
      expect(action).toEqual({ type: 'form', mode: 'match', tab: 'paste', company: 'Figma', role: 'Frontend Engineer Intern', confirmLink: false });
    }
  });
});
