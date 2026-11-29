# frozen_string_literal: true

# Run: ruby apps/mobile/fastlane/test/altool_classifier_test.rb
require "minitest/autorun"
require_relative "../altool_classifier"

class AltoolClassifierTest < Minitest::Test
  FIX = File.expand_path("fixtures", __dir__)
  RAW = File.read(File.join(FIX, "altool_real_raw.txt"))
  PREFIXED = File.read(File.join(FIX, "altool_real_fastlane_prefixed.txt"))

  def test_real_raw_output_with_exit_1_passes
    r = AltoolClassifier.classify(RAW, 1)
    assert r.ok, r.message
    assert_equal "569d7a22-8751-44c1-b37f-679f952a1b14", r.delivery_uuid
    assert_equal 1, r.tolerated.size
  end

  def test_real_fastlane_prefixed_output_passes
    assert AltoolClassifier.classify(PREFIXED, 1).ok
  end

  def test_ansi_colored_output_passes
    colored = RAW.sub("ERROR:", "\e[1m\e[31mERROR:") .sub("(4) The file doesn’t exist.", "(4) The file doesn’t exist.\e[0m")
    assert AltoolClassifier.classify(colored, 1).ok
  end

  def test_straight_apostrophe_passes
    assert AltoolClassifier.classify(RAW.gsub("’", "'"), 1).ok
  end

  def test_clean_success_exit_0_passes
    clean = RAW.lines.reject { |l| l.include?("ERROR") }.join
    assert AltoolClassifier.classify(clean, 0).ok
  end

  def test_other_error_fails
    bad = RAW + "2026-11-28 10:11:02.000 ERROR: [ContentDelivery.Uploader.1] Something else broke.\n"
    r = AltoolClassifier.classify(bad, 1)
    refute r.ok
    assert_match(/unexpected errors/, r.message)
  end

  def test_same_key_different_message_fails
    bad = RAW.sub("The file doesn’t exist. (4)", "Permission denied. (4)")
    refute AltoolClassifier.classify(bad, 1).ok
  end

  def test_tolerated_error_with_trailing_garbage_fails
    bad = RAW.sub("(4) The file doesn’t exist.", "(4) The file doesn’t exist. and more")
    refute AltoolClassifier.classify(bad, 1).ok
  end

  def test_no_upload_succeeded_fails
    r = AltoolClassifier.classify(RAW.sub("UPLOAD SUCCEEDED with no errors", "nothing"), 1)
    refute r.ok
    assert_match(/no UPLOAD SUCCEEDED/, r.message)
  end

  def test_no_delivery_uuid_fails
    refute AltoolClassifier.classify(RAW.sub(/Delivery UUID:.*/, ""), 1).ok
  end

  def test_nonzero_exit_without_tolerated_error_fails
    clean = RAW.lines.reject { |l| l.include?("ERROR") }.join
    refute AltoolClassifier.classify(clean, 1).ok
  end
end
