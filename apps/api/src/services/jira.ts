import axios from 'axios';
import { HttpsProxyAgent } from 'https-proxy-agent';

function getAgent(): any | undefined {
  const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
  if (proxy) return new HttpsProxyAgent(proxy);
  return undefined;
}

export async function fetchJiraSummary(baseUrl: string, apiToken: string) {
  const agent = getAgent();
  const client = axios.create({
    baseURL: baseUrl,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    httpAgent: agent as any,
    httpsAgent: agent as any,
  });

  const meResp = await client.get('/rest/api/3/myself');
  const me = meResp.data;

  const jql = 'updated >= -7d';
  const searchResp = await client.get('/rest/api/3/search', { params: { jql, maxResults: 0 } });
  const search = searchResp.data;

  const assignedResp = await client.get('/rest/api/3/search', { params: { jql: 'assignee = currentUser() AND resolution = Unresolved', maxResults: 0 } });
  const assigned = assignedResp.data;

  return {
    user: { accountId: me.accountId, displayName: me.displayName },
    totalsLast7Days: search.total ?? 0,
    assignedOpen: assigned.total ?? 0,
  };
}

