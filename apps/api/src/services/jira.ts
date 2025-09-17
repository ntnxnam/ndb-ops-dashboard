import { Agent } from 'undici';
import { ProxyAgent } from 'undici-proxy-agent';

function getAgent(): Agent | undefined {
  const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
  if (proxy) {
    return new ProxyAgent(proxy);
  }
  return undefined;
}

export async function fetchJiraSummary(baseUrl: string, apiToken: string) {
  const agent = getAgent();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const meResp = await fetch(new URL('/rest/api/3/myself', baseUrl), { dispatcher: agent as any, headers });
  if (!meResp.ok) throw new Error(`JIRA auth failed: ${meResp.status}`);
  const me = await meResp.json();

  const jql = 'updated >= -7d';
  const searchUrl = new URL('/rest/api/3/search', baseUrl);
  searchUrl.searchParams.set('jql', jql);
  searchUrl.searchParams.set('maxResults', '0');
  const searchResp = await fetch(searchUrl, { dispatcher: agent as any, headers });
  if (!searchResp.ok) throw new Error(`JIRA search failed: ${searchResp.status}`);
  const search = await searchResp.json();

  const assignedUrl = new URL('/rest/api/3/search', baseUrl);
  assignedUrl.searchParams.set('jql', 'assignee = currentUser() AND resolution = Unresolved');
  assignedUrl.searchParams.set('maxResults', '0');
  const assignedResp = await fetch(assignedUrl, { dispatcher: agent as any, headers });
  if (!assignedResp.ok) throw new Error(`JIRA assigned failed: ${assignedResp.status}`);
  const assigned = await assignedResp.json();

  return {
    user: { accountId: me.accountId, displayName: me.displayName },
    totalsLast7Days: search.total ?? 0,
    assignedOpen: assigned.total ?? 0,
  };
}

