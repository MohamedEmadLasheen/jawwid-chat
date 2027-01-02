import Flutter
import CallKit
import UIKit
import XCTest

@testable import Runner

/// PD-32 amendment: what an ordinary iOS push may carry into the app, and when it shows.
class RunnerTests: XCTestCase {
  private let reply: [AnyHashable: Any] = [
    "aps": ["alert": ["title": "Jawwid", "body": "The administration has replied to your feedback."]],
    "eventType": "feedback_replied",
    "notificationId": "n-1",
    "actionKind": "open_feedback",
    "feedbackId": "fb-1",
  ]

  func testATapCarriesOnlyTheAllowlistedIdShapedKeys() {
    var forged = reply
    forged["conversationId"] = "../../settings"
    forged["secret"] = "words"
    XCTAssertEqual(
      PushOpenPayload.from(forged),
      ["eventType": "feedback_replied", "notificationId": "n-1", "actionKind": "open_feedback", "feedbackId": "fb-1"]
    )
  }

  func testACallIsNeverRoutedNorShownHere() {
    let call: [AnyHashable: Any] = ["eventType": "call_started", "callId": "k-1", "conversationId": "c-1"]
    XCTAssertNil(PushOpenPayload.from(call))
    XCTAssertFalse(PushOpenPayload.showWhileOpen(call))
  }

  func testAnOrdinaryPushShowsWhileOpenButChatStaysQuiet() {
    XCTAssertTrue(PushOpenPayload.showWhileOpen(reply))
    XCTAssertFalse(PushOpenPayload.showWhileOpen(["eventType": "message_published"]))
  }

  func testAPushThatIsNotOursIsLeftToWhoeverHandledItBefore() {
    XCTAssertFalse(PushOpenPayload.isOurs(["aps": ["alert": "hi"]]))
    XCTAssertFalse(PushOpenPayload.isOurs(["eventType": "Not Ours!"]))
    XCTAssertTrue(PushOpenPayload.isOurs(reply))
    XCTAssertNil(PushOpenPayload.from(["feedbackId": "fb-1"]))
  }
}

/// 2026-12-10: what the locked-phone call screen says. The top line is the academy, the big line is the person (when the
/// push carries one) or the academy alone -- never the app name.
class CallCardTextTests: XCTestCase {
  func testTheTopLineIsTheAcademyInTheFamilysLanguage() {
    XCTAssertEqual(CallCardText.academyName(languageCode: "ar"), "أكاديمية جود")
    XCTAssertEqual(CallCardText.academyName(languageCode: "en"), "Jawwid Academy")
  }

  // PD-104: a management account's push carries the brand; nobody else's does, so their card is unchanged.
  func testTheBrandReplacesTheAcademyNameOnlyWhenThePushCarriesIt() {
    XCTAssertEqual(CallCardText.academyName(languageCode: "ar", brand: "\u{062C}\u{064E}\u{0648}\u{0651}\u{0650}\u{062F}"), "\u{062C}\u{064E}\u{0648}\u{0651}\u{0650}\u{062F}")
    XCTAssertEqual(CallCardText.academyName(languageCode: "ar", brand: nil), "أكاديمية جود")
    XCTAssertEqual(CallCardText.academyName(languageCode: "en", brand: "  "), "Jawwid Academy")
    XCTAssertEqual(CallCardText.callerLine(name: nil, role: nil, officialAcademy: false, languageCode: "ar", brand: "جَوِّد"), "جَوِّد")
  }

  func testTheProviderConfigurationCarriesTheAcademyNameNotTheAppName() {
    XCTAssertEqual(CallKitBridge.makeConfiguration(academyName: CallCardText.academyName(languageCode: "ar")).localizedName, "أكاديمية جود")
    XCTAssertEqual(CallKitBridge.makeConfiguration(academyName: CallCardText.academyName(languageCode: "en")).localizedName, "Jawwid Academy")
    XCTAssertNotEqual(CallKitBridge.makeConfiguration(academyName: "Jawwid Academy").localizedName, "Jawwid Chat")
  }

  func testTheBigLineIsTheCallersNameAndRole() {
    XCTAssertEqual(CallCardText.callerLine(name: "متصل تجريبي", role: "مشرفة", officialAcademy: false, languageCode: "ar"), "متصل تجريبي \u{2014} مشرفة")
    XCTAssertEqual(CallCardText.callerLine(name: "Sample Caller", role: "Supervisor", officialAcademy: false, languageCode: "en"), "Sample Caller \u{2014} Supervisor")
  }

  func testANameWithoutARoleIsTheNameAlone() {
    XCTAssertEqual(CallCardText.callerLine(name: "Sample Caller", role: nil, officialAcademy: false, languageCode: "en"), "Sample Caller")
    XCTAssertEqual(CallCardText.callerLine(name: " Sample Caller ", role: "  ", officialAcademy: false, languageCode: "en"), "Sample Caller")
  }

  func testAnOlderPayloadWithoutThemFallsBackToTheAcademyNameAlone_neverJawwid() {
    for lang in ["ar", "en"] {
      let line = CallCardText.callerLine(name: nil, role: nil, officialAcademy: false, languageCode: lang)
      XCTAssertEqual(line, CallCardText.academyName(languageCode: lang))
      XCTAssertNotEqual(line, "Jawwid")
    }
    XCTAssertEqual(CallCardText.callerLine(name: "", role: "Supervisor", officialAcademy: false, languageCode: "en"), "Jawwid Academy")
  }

  func testTheCheckFollowsTheServersFlagOnly() {
    XCTAssertEqual(CallCardText.callerLine(name: nil, role: nil, officialAcademy: true, languageCode: "en"), "Jawwid Academy \u{2713}")
    XCTAssertEqual(CallCardText.callerLine(name: "Sample Caller", role: "Supervisor", officialAcademy: true, languageCode: "en"), "Sample Caller \u{2014} Supervisor \u{2713}")
    XCTAssertFalse(CallCardText.callerLine(name: "Sample Caller", role: "Supervisor", officialAcademy: false, languageCode: "en").contains("\u{2713}"))
  }

  func testTheLanguageIsThePushsOwnElseThePhones() {
    XCTAssertEqual(CallCardText.languageCode(payloadLocale: "en", preferredLanguages: ["ar-EG"]), "en")
    XCTAssertEqual(CallCardText.languageCode(payloadLocale: "ar", preferredLanguages: ["en-US"]), "ar")
    XCTAssertEqual(CallCardText.languageCode(payloadLocale: nil, preferredLanguages: ["ar-EG"]), "ar")
    XCTAssertEqual(CallCardText.languageCode(payloadLocale: "fr", preferredLanguages: ["en-US"]), "en")
    XCTAssertEqual(CallCardText.languageCode(payloadLocale: nil, preferredLanguages: []), "en")
  }
}

