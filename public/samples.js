// Physical product samples only. A reviewed rule expires when the event changes.
const labels={
 none:'No bid sample found',paper:'Sample invoice only',request:'Sample on request',
 later:'Sample after opening',required:'Sample required',conditional:'Sample depends on item',
 unclear:'Sample rule unclear',unknown:'Sample unverified'
}
const guidance={
 '008':'Obtain the C80 uniform specifications and sample instructions. The combined notice is insufficient.',
 '009':'Obtain the C81 shirt specifications and sample instructions separately from C80.',
 '010':'Check the current Kentucky VSS amendment and both category attachments. The earlier revision cannot establish the current rule.',
 '015':'Check the KPN general supplies package and individual line instructions.',
 '016':'Check the KPN art supplies package and individual line instructions.',
 '019':'Obtain the item list. The procurement notice does not settle sample timing.',
 '020':'Recheck the current uniform solicitation for evaluation garments and fitting requirements.',
 '022':'Verify all three issuer documents and any line-specific sample instructions.',
 '025':'Check the full OSC package. The legal notice alone is insufficient.',
 '028':'The posted link leads to bidder registration. Obtain the actual tote specifications.',
 '029':'Obtain the official packet and check separate package instructions.',
 '030':'Check the invitation, attachments and current portal answers.',
 '031':'Check the Bonfire response fields and current addenda.',
 '033':'The sample ethics form is paperwork. Verify the product rules in the invitation.',
 '034':'Obtain the current Region 7 packet and category requirements.',
 '036':'Check the printing specifications for physical work examples and proofs.',
 '045':'Verify garment samples and the latest answers separately from fitting obligations.'
}
const reviewed={
 '105':["2026-12-30-S01", "260290-005", "2027-01-11T14:30:00-05:00", "none", "No physical sample identified at bid or later in the posted packet. Recheck amendments.", "Dec 24 RFQ pp. 1\u20137, 14\u201317"],
 '104':["2026-12-30-S01", "6100067284", "2027-01-07T10:00:00-05:00", "unknown", "Advertisement does not establish bid-time or later sample requirements.", "Dec 30 advertisement, Description and Solicitation Information"],
 '103':["2026-12-30-S01", "RFB 951", "2027-01-06T12:59:00-06:00", "unknown", "No sample identified in event files; general terms still to verify.", "Dec 28 price pp. 1\u20132; specs p. 1; instructions p. 1"],
 '102':["2026-12-30-S01", "27-180", "2027-01-06T14:00:00-05:00", "none", "No physical sample identified at bid or later in the posted packet. Recheck amendments.", "Dec 15 notice and package pp. 1, 9\u201313"],
 '101':["2026-12-30-S01", "260291-005", "2026-12-31T14:30:00-05:00", "none", "No physical sample identified at bid or later in the posted packet. Recheck amendments.", "Dec 28 RFQ pp. 1\u20133"],
 '100':["2026-12-30-S01", "260289-005", "2026-12-31T14:30:00-05:00", "none", "No physical sample identified at bid or later in the posted packet. Recheck amendments.", "Dec 24 RFQ pp. 1\u20134"],
 '099':["2026-12-30-S01", "SRC0000278", "2027-01-12T10:00:00-05:00", "unknown", "No sample rule verified; obtain specifications.", "SCBO 71057, Dec 23 notice"],
 '098':["2026-12-30-S01", "ES #056 17 2026", "2027-02-12T13:00:00-05:00", "required", "Samples and documents required at opening, Feb 12 at 1 pm ET. Quantity unverified.", "City Record 20261215012, Dec 28 correction"],
 '097':["2026-12-30-S01", "Q27-110", "2027-01-04T16:30:00-05:00", "none", "No physical sample specified in invitation. Confirm event requirements.", "Q27-110 invitation pp. 1\u20135"],
 '096':["2026-12-30-S01", "2027-2000-0069", "2027-01-25T18:00:00-05:00", "later", "Apparent low bidder may need free samples before award. Items and deadline set on request.", "ITB pp. 6, 18 \u00a72.28"],
 '095':["2026-12-30-S01", "B2728698", "2027-01-04T10:00:00-05:00", "unknown", "Sample requirements unverified.", "B2728698 amended bulletin and item 1"],
 '011':["2026-12-22-A1", "2027-P-02", "2027-01-04T15:00", "required", "One adult and one child shirt must arrive by Jan 4, 2027 at 3 pm ET. Comparable screen printing is acceptable. The final artwork is optional for samples.", "RFP checklist and Addendum 1 p. 2"],
 '026':["2026-12-21-A1-VERIFY", "010827AB", "2027-01-08T12:00:00-05:00", "required", "One of each required garment type with the proposal. Verify the updated item list and addendum before shipping.", "Uniform RFP §16.1 p. 17 and buyer Q&A"],
 '027':["2026-12-21-A1", "IFB 010827CV", "2027-01-11T12:00:00-05:00", "unclear", "Only sample contracts were identified in the older packet. Check the current addendum and item schedule before ruling out product samples.", "MATA invitation p. 3 and revision hold"],
 '046':["2026-10-13-R01", "837-27", "2027-01-14T17:00", "request", "The invitation allows later requests for labeled, free samples within the stated response time. Verify item-specific terms in the portal before bidding.", "BuyBoard invitation pp. 42 and 44, §6"],
 '047':[null, "840-27", "2027-01-28T17:00", "request", "The invitation allows later requests for labeled, free samples within the stated response time. Verify item-specific terms in the portal before bidding.", "BuyBoard invitation pp. 41 and 43, §6"],
 '078':["2026-12-21-R01", "ITB 27-008", "2027-03-31T12:00:00-06:00", "conditional", "Confirm that the offered product is already approved before bidding. For an alternate, supply a free full case and obtain approval first.", "27-008 invitation p. 2 and buyer Q&A p. 1"],
 '089':["2026-12-21-R01", "270068-005", "2026-12-29T14:30:00-05:00", "unclear", "The county permits submission with the bid or upon request. Verify which applies to the proposed items before omitting samples. Alternate samples may be due within 14 days of request.", "Erie 270068-005, pp. 4 and 10"],
 '091':["2026-12-21-R01", "12072026BLCCF4", "2026-12-29T10:30:00-05:00", "required", "Mail labeled garment and footwear samples for each category offered. Receipt by Dec 29, 2026 at 4 pm ET is mandatory. Missing samples disqualify the bid.", "Luzerne 12072026BLCCF4, p. 8 and item specifications"],
 '092':["2026-12-21-R01", "RFQ 695014", "2027-01-04T16:00:00-05:00", "required", "Submit a free sample of each offered hood and a full pair of each glove type with the proposal. Initial hoods may be unprinted. Shortlisted bidders face additional wear tests.", "RFQ 695014 §4.4 and Addendum 1 Q4–6"],
 '094':["2026-12-21-R01", "OSP 37957", "2026-12-31T15:00:00-05:00", "conditional", "Specified stock needs no sample. An alternate requires a printed stock sample received by Dec 29, 2026, ahead of the revised close.", "RFB V2 Printed Substrate Sample and Addendum 1 Q5"],
 '032':[null,"547-10-22-26","2027-01-15T17:00","conditional","Provide free samples for lines marked Y under Need Sample, including bath tissue and germicidal bleach. Check each line against Addendum 1. Confirm timing before bidding. Late samples risk rejection.","Fremont §10 p. 5, item tables pp. 13 and 17, Addendum 1 pricing form"],
 '013':[null, "18651 Add. 3", "2027-01-05T16:00", "required", "Send a representative physical set for the categories offered using university artwork. Email tracking before close. No distinct receipt cutoff found. Confirm the shipping address before dispatch.", "RFP 18651 Add. 3, pp. 21–22, §§51–52"],
 '017':["2026-12-18-QA-20b1059d", "ITB 27-018", "2027-01-15T17:30", "paper", "Include a sample invoice. No physical product shipment specified for initial submission. Product samples may be called for later. Digital proofs are a separate approval step.", "ITB pp. 3, 23 and Q&A p. 13, Q53"],
 '018':["2026-12-21-R01", "W911YU27QA002", "2027-01-06T22:00:00-05:00", "none", "The reviewed notice does not call for physical shirts. The mock-up is a buyer reference. Recheck the current notice before filing.", "Solicitation W911YU27QA002 and shirt mock-up"],
 '021':[null, "MC81-01077-5447", "2027-01-07T14:00", "required", "Include the actual offered bag, manufacturer, catalog number and packaging information. Deliver with the bid to room D415. No separate later deadline is given for this sample.", "MC81-01077-5447, p. 49 and submission instructions"],
 '023':["2026-12-20-R02", "JSU-27-0004", "2027-01-07T15:00", "unclear", "The evaluation mentions submitted samples but gives no clear physical submission instructions. Get written clarification before relying on a sample-free bid.", "RFP JSU-27-0004, pp. 3 and 9"],
 '050':["2026-12-16-R01", "7133.13", "2027-01-11T14:00", "conditional", "For equivalents or lines without a named brand and model, send separate labeled samples to the Food and Nutrition warehouse before opening. Use the specified pack size. Confirm the exact brand and model exception before omitting samples.", "Cover §§6a–c, General Conditions I.F–G and stipulations XXIV.E"],
 '051':["2026-12-18-A5", "71412706", "2027-01-04T15:00", "later", "Bid without sending trays now. New suppliers must provide samples during negotiations for testing and approval.", "Addendum 5, pp. 1 and 3"],
 '052':["2026-12-17-R01", "B27-0101", "2027-01-20T13:00", "request", "No upfront shipment specified. CiTi may request a free representative sample, especially for an equivalent. Follow any line-specific directions.", "B27-0101, pp. 3 and 6, §§23–24"],
 '053':["2026-12-17-R01", "B27-0301", "2027-01-20T13:30", "request", "No upfront shipment specified. CiTi may request a free representative sample, especially for an equivalent. Check each offered line.", "B27-0301, pp. 3 and 6, §§23–24"],
 '055':["2026-12-18-A1", "B2728648", "2027-01-04T08:00", "none", "No physical mat requested in the reviewed specifications. Prepare product evidence and grommet photos. Check live submission fields.", "B2728648, revised specifications and seller checklist"],
 '056':["2026-12-20-R01", "IFB-2498", "2027-01-07T14:00", "required", "Submit a representative diploma with the bid for paper, seal color and detail matching. Use a compliant domestic source.", "IFB 2498, pp. 12 and 14"],
 '057':["2026-12-20-R01", "IFB 7161.7", "2027-01-07T14:00", "later", "The cover checks Yes and Subsequent to bid opening. Prepare separate labeled wipes for testing. Confirm whether the exact model exception applies before relying on it.", "Cover §§6a–c and General Conditions I.F"],
 '063':["2026-12-20-R01", "B2728663", "2027-01-04T08:00", "none", "No physical mirror requested in the reviewed specification. Supply the specification sheet and fastener evidence. Verify portal fields.", "Revised security mirror specification and seller checklist"],
 '065':["2026-12-20-R01", "B2728610", "2026-12-28T00:00", "none", "No physical panel requested in the reviewed event. Provide detailed product specifications and verify the live submission fields.", "B2728610 listing and seller checklist"],
 '071':["2026-12-20-R01", "IFB 219991", "2027-01-20T15:00:00-05:00", "none", "The comparison basket is for pricing. No physical samples specified with the bid.", "IFB 219991, pp. 13 and 37, Exhibit O"],
 '072':["2026-12-20-R01", "IFB B-27-021R", "2027-01-28T12:00:00-05:00", "request", "If requested, supply evaluation samples at no cost. Equivalent-item inspection samples are due within five business days of request.", "IFB B-27-021R, pp. 30 and 32"],
 '073':["2026-12-20-R01", "EVT0010998", "2027-01-19T15:00:00-05:00", "required", "At least three labeled representative samples per materially different construction, face stock, adhesive system and finish. Page 31 requires arrival a week before Jan 19 closing (plan receipt by Jan 12); pp. 3 and 27 say before close. Confirm the controlling deadline and receiving address. No separate samples solely for quantity or numbering differences.", "EVT0010998, pp. 3, 27 and 31, sample delivery instructions"],
 '083':["2026-12-21-R01", "Bid 1901", "2027-01-08T15:00:00-05:00", "required", "Deliver three exact reams with specifications by opening. Include letter white, legal white and letter colored, with manufacturer, brand and item number on wrappers.", "Bid 1901, pp. 2–3, §§15–17"],
 '084':["2026-12-18-A1", "BPS-2027-001", "2027-01-15T12:00:00-05:00", "none", "No physical battery sample specified in the reviewed lot. Verify any item-specific instructions before submission.", "Brockton Lot 8, invitation and Addendum 1"],
 '085':["2026-12-21-R01", "26/27-082", "2027-01-13T12:00:00-05:00", "request", "For reviewed lines, no upfront shipment specified. The district can request a free representative sample before award or shipment. Follow item-specific instructions.", "Nassau BOCES 26-27-082, terms p. 17"],
 '086':["2026-12-21-R01", "26-01", "2027-01-06T13:00:00-05:00", "required", "Deliver one ream of the exact brand and grade with the bid before opening. Testing consumes the sample.", "Bid 26-01, pp. 6 and 9, §1.8"],
 '087':["2026-12-21-R01", "645-RFQ-3264-2027", "2026-12-29T14:00:00-05:00", "request", "Bid without a physical sample now. The apparent low bidder may have to supply free samples within five days of request before award.", "Iowa DOT 645-RFQ-3264-2027, p. 2"],
 '088':["2026-12-21-R01", "WFL 2027-62", "2027-01-07T15:00:00-05:00", "required", "Deliver five individually labeled samples of every listed item by opening. Plan on at least 65 across 13 lines. Confirm the current line list and label format.", "WFL 2027-62, final bid p. 14 and Samples Required p. 1"],
}
export function samples(p){
 const key=p.id.slice(3),r=reviewed[key]
 const valid=r && (p.revision??null)===r[0] && p.code===r[1] && p.due===r[2] && !p.relatedProjects?.length
 const status=valid?r[3]:'unknown'
 const note=valid?r[4]:r?'Event changed. Recheck the latest sample instructions.':guidance[key]||'Check current specifications and amendments before omitting samples.'
 return {status,label:labels[status],note,ref:valid?r[5]:'Buyer confirmation needed',order:String(Object.keys(labels).indexOf(status))}
}
