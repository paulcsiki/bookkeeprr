# frozen_string_literal: true

# Pure classifier for `xcrun altool --upload-app` output. No I/O, so it can be
# tested against real captured output (fastlane/test/altool_classifier_test.rb).
module AltoolClassifier
  # The one altool message known to be harmless: its resume-state cache file is
  # missing on a fresh runner. Real output looks like
  #   2026-11-28 10:11:01.717 ERROR: [ContentDelivery.Uploader.7730CA5800] Failed to
  #   create URL for 'CDUploaderStateInfoResumeFilePath'. The file doesn’t exist. (4)
  #   The file doesn’t exist.
  # Tolerated: an optional "[altool] " prefix (added by fastlane), an optional
  # "YYYY-MM-DD HH:MM:SS.mmm" timestamp, either apostrophe style, and the optional
  # "(<errno>) The file doesn't exist." tail. The message body is otherwise exact.
  APOS = "['\u2019]"
  BENIGN_ERROR = /\A(?:\[altool\] )?(?:\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+\s+)?ERROR: \[ContentDelivery\.Uploader[^\]]*\] Failed to create URL for 'CDUploaderStateInfoResumeFilePath'\. The file doesn#{APOS}t exist\.(?: \(\d+\) The file doesn#{APOS}t exist\.)?\z/

  Result = Struct.new(:ok, :message, :delivery_uuid, :tolerated, keyword_init: true)

  # output: combined stdout+stderr of altool; exit_status: its integer exit code.
  def self.classify(output, exit_status)
    clean = output.gsub(/\e\[[0-9;]*m/, "")
    lines = clean.lines.map(&:strip)
    succeeded = lines.any? { |l| l.include?("UPLOAD SUCCEEDED") }
    uuid = clean[/Delivery UUID:\s*([0-9A-Fa-f-]{36})/, 1]
    tolerated = lines.select { |l| l =~ BENIGN_ERROR }
    suspicious = lines.select { |l| l =~ /\b(ERROR|FAILED)\b/i && l !~ BENIGN_ERROR }

    fail_with = ->(msg) { Result.new(ok: false, message: msg, delivery_uuid: uuid, tolerated: tolerated) }
    unless suspicious.empty?
      return fail_with.call("TestFlight upload reported unexpected errors (altool exit #{exit_status}): #{suspicious.first(3).join(' | ')}")
    end
    return fail_with.call("TestFlight upload failed: no UPLOAD SUCCEEDED line (altool exit #{exit_status})") unless succeeded
    return fail_with.call("TestFlight upload not confirmed: altool printed no Delivery UUID (altool exit #{exit_status})") unless uuid
    if exit_status != 0 && tolerated.empty?
      return fail_with.call("TestFlight upload failed: altool exit #{exit_status} with no known resume-file message")
    end
    Result.new(ok: true, message: "ok", delivery_uuid: uuid, tolerated: tolerated)
  end
end
