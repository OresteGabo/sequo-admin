import { activeRiderInPersonVisit, recordRiderInPersonReview, riderInPersonIntent } from '../src/riderInPersonReview.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { computed } from 'vue'
import { displayAdminError } from '../src/adminErrors.ts'
import { adminLanguage, setAdminLanguage } from '../src/adminLocale.ts'
import {
 blankPartnerDraft, draftFromDetails, parsePartnerMapPin, partnerDetails, partnerDocumentReplacementIntent,
 partnerDocumentsAwaitingApproval, partnerMapPinUrl, requestPartnerDocumentReplacement,
 partnerRejectionEmailMessage, preparePartnerIntent, restorePartnerIntent, sendPartnerIntent, verifyPartnerOperation,
 readRiderReviewAttachment, requestRiderInformation, riderInformationIntent, riderReviewAttachmentUrl, riderReviewDownloadName,
} from '../src/partnerOnboarding.ts'
const actor='reviewer',key='saved-partner-action',applicationId='ac04e3ad-81aa-45c0-85ed-792737042e40'
const draft=()=>({...blankPartnerDraft(),displayName:'Partner',phoneNumber:'+22890123457',city:'Lomé',neighborhood:'Tokoin',vehicleType:'Moto'})
const details=()=>partnerDetails('RIDER',draft())
const preview=()=>({details:details(),existingAccount:{id:'user-existing',publicReference:'UEA-XXX-XXX',displayName:'Original name',email:null,phoneNumber:'+22890123457',roles:['CUSTOMER'],updatedAt:'2026-11-09T17:00:00.123456Z'}})
test('one-step registration needs contact and profile details, not an account reference',()=>{
 const data=details();assert.equal(data.phoneNumber,'+22890123457');assert.equal(data.email,null);assert.equal('userId' in data,false)
 assert.throws(()=>partnerDetails('RIDER',{...draft(),phoneNumber:''}))
 assert.throws(()=>partnerDetails('HUB',{...draft(),businessName:'Hub'}))
 assert.throws(()=>partnerDetails('RIDER',{...draft(),vehicleType:'Boat'}))
})
test('signed-in Rider approval accepts missing locality while preserving legacy submissions', () => {
 const existing = details()
 const withoutAddress = {...existing, city:'Lomé', neighborhood:'', landmark:null}
 const application = {id:applicationId, kind:'RIDER', state:'PENDING', details:withoutAddress, signedInRiderApplicant:true,
  updatedAt:'2026-11-09T17:00:00.654321Z'}
 const stage = partnerDetails('RIDER', draftFromDetails(withoutAddress), '', application)
 assert.deepEqual(stage, withoutAddress)
 assert.deepEqual(preparePartnerIntent(actor, 'RIDER', {...preview(), details:stage}, 'Verified applicant', key, 'Freelancer', application).body.details, withoutAddress)
 assert.deepEqual(partnerDetails('RIDER', draftFromDetails(existing), '', {...application, details:existing}), existing)
 assert.throws(() => partnerDetails('RIDER', draftFromDetails(withoutAddress)))
 assert.throws(() => partnerDetails('RIDER', draftFromDetails(withoutAddress), '', {...application, signedInRiderApplicant:false}))
 assert.throws(() => partnerDetails('VENDOR', {...draftFromDetails(withoutAddress), businessName:'Shop'}, '', application))
})
test('partner evidence blocks approval only for incomplete required document reviews', async () => {
 const document = {kind:'BUSINESS_REGISTRATION', state:'RECEIVED', revision:'document-v1', canRequestReplacement:true}
 const application = {id:applicationId, kind:'VENDOR', state:'PENDING', updatedAt:'2026-12-30T12:30:00Z', history:[],
  documentReview:{required:true, documents:[document]}}
 const intent = partnerDocumentReplacementIntent(application, 'BUSINESS_REGISTRATION', '  Retake the photo.  ', key)
 assert.deepEqual(intent, {message:'Retake the photo.', expectedApplicationUpdatedAt:application.updatedAt, idempotencyKey:key})
 assert.equal(partnerDocumentsAwaitingApproval(application), false)
 assert.equal(partnerDocumentsAwaitingApproval({...application, documentReview:null}), false)
 const requested = {...application, updatedAt:'2026-12-30T12:35:00Z', documentReview:{required:true,
  documents:[{...document,state:'REPLACEMENT_REQUESTED', replacementReason:intent.message, canRequestReplacement:false}]}}
 assert.equal(partnerDocumentsAwaitingApproval(requested), true)
 assert.throws(() => partnerDocumentReplacementIntent(requested, document.kind, intent.message, key))
 assert.throws(() => partnerDocumentReplacementIntent({...application,state:'APPROVED'}, document.kind, intent.message, key))
 assert.throws(() => partnerDocumentReplacementIntent({...application,kind:'RIDER'}, document.kind, intent.message, key))
 assert.throws(() => partnerDocumentReplacementIntent(application, document.kind, '   ', key))
 assert.equal(await requestPartnerDocumentReplacement(async (path,retry,method,body) => {
  assert.equal(path, `/api/admin/web/partner-applications/${applicationId}/documents/BUSINESS_REGISTRATION/request-replacement`)
  assert.equal(method, 'POST')
  assert.equal(retry, true)
  assert.deepEqual(body, intent)
  return requested
 }, application, document.kind, intent), requested)
 await assert.rejects(requestPartnerDocumentReplacement(async () => application, application, document.kind, intent))
})
test('merchant approval accepts an address without a pin and preserves a location the applicant supplied', () => {
 const merchant = {...draft(), businessName:'Fixture shop'}
 const noPin = partnerDetails('VENDOR', merchant)
 assert.equal(noPin.latitude, null)
 assert.equal(noPin.longitude, null)
 const saved = {...noPin, latitude:6.131, longitude:1.221}
 assert.deepEqual(partnerDetails('VENDOR', draftFromDetails(saved)), saved)
})

test('relay onboarding uses the marker in the map link and preserves an existing pin when the link is blank', () => {
 const relay = {...draft(), businessName:'Fixture relay', latitude:'6.21', longitude:'-0.18'}
 const link = 'https://www.openstreetmap.org/?mlat=6.131&mlon=1.221#map=17/6.13/1.22'
 assert.deepEqual(parsePartnerMapPin(link), {latitude:6.131, longitude:1.221})
 assert.equal(partnerDetails('HUB', relay).latitude, 6.21)
 const moved = partnerDetails('HUB', relay, link)
 assert.equal(moved.latitude, 6.131)
 assert.equal(moved.longitude, 1.221)
 assert.deepEqual(parsePartnerMapPin(partnerMapPinUrl(0, -180)), {latitude:0, longitude:-180})
})

test('relay onboarding rejects map views without an exact marker and invalid links even when a pin exists', () => {
 const relay = {...draft(), businessName:'Fixture relay', latitude:'6.21', longitude:'-0.18'}
 for (const link of [
  'https://www.openstreetmap.org/#map=17/6.13/1.22',
  'https://www.openstreetmap.org/?mlat=6.131',
  'https://www.openstreetmap.org/?mlat=91&mlon=1.221',
  'https://www.openstreetmap.org/?mlat=6.131&mlat=6.21&mlon=1.221',
  'https://www.openstreetmap.org.example.test/?mlat=6.131&mlon=1.221',
  'https://someone@www.openstreetmap.org/?mlat=6.131&mlon=1.221',
 ]) {
  assert.equal(parsePartnerMapPin(link), null)
  assert.throws(() => partnerDetails('HUB', relay, link))
 }
})

test('review binds the exact existing account and application revisions and freezes edited details',()=>{
 const p=preview(),app={id:applicationId,kind:'RIDER',state:'PENDING',details:details(),updatedAt:'2026-11-09T17:00:00.654321Z'}
 const intent=preparePartnerIntent(actor,'RIDER',p,'Verified applicant',key,'Freelancer',app)
 p.details.displayName='Changed after review'
 assert.equal(intent.body.details.displayName,'Partner')
 assert.equal(intent.body.expectedUserUpdatedAt,'2026-11-09T17:00:00.123456Z')
 assert.equal(intent.body.expectedApplicationUpdatedAt,'2026-11-09T17:00:00.654321Z')
 assert.equal(intent.applicationId,applicationId)
 assert.throws(()=>preparePartnerIntent(actor,'RIDER',preview(),'Approved',key,'Freelancer',{...app,state:'APPROVED'}))
})
test('recovered reviews are bound to the current reviewer and partner page',()=>{
 const intent=preparePartnerIntent(actor,'RIDER',preview(),'Verified',key,'Freelancer')
 assert.deepEqual(restorePartnerIntent(JSON.stringify(intent),actor,'RIDER'),intent)
 assert.throws(()=>restorePartnerIntent(JSON.stringify(intent),'another-reviewer','RIDER'))
 assert.throws(()=>restorePartnerIntent(JSON.stringify(intent),actor,'HUB'))
})
test('submissions preserve retry identity and reject an unconfirmed actor or missing profile',async()=>{
 const intent=preparePartnerIntent(actor,'RIDER',preview(),'Verified',key,'Freelancer')
 const expected={id:'operation',actorUserId:actor,kind:'RIDER',action:'REGISTER',applicationId:null,userId:'user-existing',entityId:'rider-existing',userReference:'UEA-XXX-XXX',entityReference:'CEA-XXX-XXX'}
 let sent
 assert.deepEqual(await sendPartnerIntent(async(path,retry,method,body)=>{sent={path,method,body};return expected},intent),expected)
 assert.equal(sent.path,'/api/admin/web/onboarding/RIDER');assert.equal(sent.method,'POST');assert.equal(sent.body.idempotencyKey,key)
 await assert.rejects(sendPartnerIntent(async()=>({...expected,actorUserId:'another'}),intent))
 await assert.rejects(sendPartnerIntent(async()=>({...expected,entityId:null}),intent))
})

test('saved rejection readback confirms the same action and application', () => {
 const intent = {actorId:actor,kind:'RIDER',action:'REJECT',applicationId,body:{reason:'Service area unavailable.',idempotencyKey:key}}
 const result = {id:'operation',actorUserId:actor,kind:'RIDER',action:'REJECT',applicationId}
 assert.equal(verifyPartnerOperation(result,intent),result)
 assert.throws(() => verifyPartnerOperation({...result,action:'APPROVE'},intent))
 assert.throws(() => verifyPartnerOperation({...result,applicationId:'another-application'},intent))
})

test('rejection email messaging follows server status and never assumes delivery', () => {
 const operation = {action:'REJECT',details:{email:'demo@example.test'}}
 assert.equal(partnerRejectionEmailMessage(operation),null)
 assert.equal(partnerRejectionEmailMessage({...operation,rejectionEmailStatus:'QUEUED'}),'Email queued for demo@example.test.')
 assert.equal(partnerRejectionEmailMessage({...operation,rejectionEmailStatus:'SENT'}),'The email provider accepted the message for demo@example.test.')
 assert.match(partnerRejectionEmailMessage({...operation,details:{email:null},rejectionEmailStatus:'NO_EMAIL'}),/Email unavailable/)
 assert.match(partnerRejectionEmailMessage({...operation,rejectionEmailStatus:'NOT_QUEUED'}),/No rejection email was queued/)
})

test('current validation and email status follow the language without changing the saved record', () => {
 const previousLanguage = adminLanguage.value
 setAdminLanguage('en')
 try {
  let failure
  assert.throws(() => partnerDetails('RIDER', {...draft(), vehicleType: 'Boat'}), error => {
   failure = error
   return true
  })
  const operation = {action: 'REJECT', details: {email: 'demo@example.test'}, rejectionEmailStatus: 'QUEUED'}
  const warning = computed(() => displayAdminError(failure, 'Fallback'))
  const deliveryStatus = computed(() => partnerRejectionEmailMessage(operation))

  assert.equal(warning.value, 'Choose the rider vehicle.')
  assert.equal(deliveryStatus.value, 'Email queued for demo@example.test.')

  setAdminLanguage('fr')
  assert.equal(warning.value, 'Choisissez le véhicule du livreur.')
  assert.equal(deliveryStatus.value, 'E-mail mis en file d’attente pour demo@example.test.')

  setAdminLanguage('en')
  assert.equal(warning.value, 'Choose the rider vehicle.')
  assert.equal(operation.rejectionEmailStatus, 'QUEUED')
 } finally {
  setAdminLanguage(previousLanguage)
 }
})


test('In-person review binds the visit and application revision, and confirms only recorded originals', async () => {
 const reference = 'RV-1A23-456D-7X9Y'
 const originals = ['IDENTITY_PHOTO', 'PROFILE_PHOTO']
 const application = {id:applicationId,kind:'RIDER',state:'PENDING',signedInRiderApplicant:true,details:details(),
  updatedAt:'2026-11-09T17:00:00.654321Z',history:[],reviewRequests:[{respondedAt:null,requiredPhotoKinds:originals}],
  verification:{method:'IN_PERSON',visit:{site:{id:'fixture-office',name:'Fixture office',address:'Fixture street'},
    selectedAt:'2026-11-09T16:30:00Z',verifiedAt:null,siteAvailable:true,requiredOriginalKinds:originals}}}
 assert.equal(activeRiderInPersonVisit(application)?.site.id, 'fixture-office')
 assert.equal(activeRiderInPersonVisit(application)?.reference, undefined)
 assert.throws(() => riderInPersonIntent(application,reference,['IDENTITY_PHOTO'],key))
 assert.throws(() => riderInPersonIntent(application,reference,['PROFILE_PHOTO','PROFILE_PHOTO'],key))
 assert.throws(() => riderInPersonIntent(application,'',originals,key))
 assert.throws(() => riderInPersonIntent({...application,state:'APPROVED'},reference,originals,key))
 assert.throws(() => riderInPersonIntent({...application,verification:{method:'IN_PERSON',visit:{...application.verification.visit,siteAvailable:false}}},reference,originals,key))
 const intent = riderInPersonIntent(application,` ${reference.toLowerCase()} `,[...originals].reverse(),key)
 assert.ok(Object.isFrozen(intent) && Object.isFrozen(intent.checkedPhotoKinds))
 assert.deepEqual(intent,{visitReference:reference,checkedPhotoKinds:originals,expectedApplicationUpdatedAt:application.updatedAt,idempotencyKey:key})
 const confirmed = {...application,verification:{method:'IN_PERSON',visit:{...application.verification.visit,reference,verifiedAt:'2026-11-09T17:01:00Z'}}}
 assert.equal(await recordRiderInPersonReview(async(path,retry,method,body) => {
  assert.equal(path,`/api/admin/web/partner-applications/${applicationId}/rider-in-person-verification`)
  assert.equal(retry,true)
  assert.equal(method,'POST')
  assert.equal(body,intent)
  return confirmed
 },applicationId,intent),confirmed)
 await assert.rejects(recordRiderInPersonReview(async()=>({...confirmed,id:'other-application'}),applicationId,intent))
 await assert.rejects(recordRiderInPersonReview(async()=>confirmed,applicationId,{...intent,visitReference:'RV-1111-2222-3333'}))
 await assert.rejects(recordRiderInPersonReview(async()=>application,applicationId,intent))
})


test('Rider information requests preserve the reviewed revision and retry identity', async () => {
 const application = {id:applicationId,kind:'RIDER',state:'PENDING',details:details(),updatedAt:'2026-11-09T17:00:00.654321Z',history:[],reviewRequests:[],canRequestInformation:true}
 const intent = riderInformationIntent(application,'  Please attach\r\n\ta supporting document.  ',true,key)
 assert.ok(Object.isFrozen(intent))
 assert.deepEqual(intent,{message:'Please attach a supporting document.',attachmentRequired:true,expectedApplicationUpdatedAt:application.updatedAt,idempotencyKey:key})
 assert.throws(() => riderInformationIntent({...application,kind:'HUB'},'Please update your details.',false,key))
 assert.throws(() => riderInformationIntent({...application,reviewRequests:[{respondedAt:null}]},'Please update your details.',false,key))
 const current = {...application,canRequestInformation:false,reviewRequests:[{id:'review-open',message:intent.message,attachmentRequired:true,respondedAt:null,attachments:[]}]}
 assert.equal(await requestRiderInformation(async(path,retry,method,body) => {
  assert.equal(path,`/api/admin/web/partner-applications/${applicationId}/request-information`)
  assert.equal(method,'POST')
  assert.equal(body,intent)
  return current
 },applicationId,intent),current)
 await assert.rejects(requestRiderInformation(async()=>({...current,id:'another-application'}),applicationId,intent))
 await assert.rejects(requestRiderInformation(async()=>application,applicationId,intent))
})

test('private attachment downloads require the exact permitted file format and byte size', async () => {
 const file = { id:'review-file',fileName:'Applicant document.pdf',contentType:'application/pdf',byteSize:4 }
 assert.equal(riderReviewDownloadName(file),'rider-review-review-file.pdf')
 assert.equal(riderReviewAttachmentUrl(applicationId,file.id),`/api/admin/web/partner-applications/${applicationId}/review-attachments/${file.id}`)
 assert.throws(() => riderReviewDownloadName({...file,contentType:'text/html'}))
 assert.throws(() => riderReviewDownloadName({...file,byteSize:5*1024*1024+1}))
 const headers = {'Content-Type':'application/pdf'}
 assert.equal((await readRiderReviewAttachment(new Response('file',{headers}),file)).size,4)
 await assert.rejects(readRiderReviewAttachment(new Response('files',{headers}),file))
 await assert.rejects(readRiderReviewAttachment(new Response('bad!',{headers:{'Content-Type':'text/html'}}),file))
 await assert.rejects(readRiderReviewAttachment(new Response('file',{headers:{...headers,'Content-Length':'2'}}),file))
 await assert.rejects(readRiderReviewAttachment(new Response('{}',{status:403}),file),error=>error.status===403)
})
