// Who a product can be for, in the order the player sees them. Each asks three things of a product: the kind of app
// (want names it; categories lists the kinds, and null means the company's first one of its kind), the approach
// (angles) and what it is good at (stat). channel: whose name in the period their campaign carries. who: the audience
// in a sentence.
export const AUDIENCE_DATA = {
  everybody: {
    want: 'everyday', categories: ['notes', 'email', 'pm', 'design', 'video'],
    angles: ['boxed', 'freemium', 'mobile', 'voice', 'summarizer'], stat: 'polish', channel: 'ads', who: 'everybody',
  },
  fans: {
    want: 'first', categories: null,
    angles: ['boxed', 'api', 'copilot', 'agent', 'native'], stat: 'novelty', channel: 'community', who: 'fans',
  },
  companies: {
    want: 'serious', categories: ['support', 'crm', 'hr', 'recruiting', 'accounting', 'legal', 'security'],
    angles: ['boxed', 'onprem', 'vertical', 'workflow', 'web'], stat: 'reliability', channel: 'conference', who: 'companies',
  },
};
