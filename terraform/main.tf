locals {
  full_repo = "${var.github_owner}/${var.github_repo}"
  g_host    = "googleapis.com"
}

resource "google_project_service" "apis" {
  for_each = toset([
    "analyticsdata.${local.g_host}",
    "iamcredentials.${local.g_host}",
  ])

  project            = var.gcp_project_id
  service            = each.value
  disable_on_destroy = false
}

resource "google_service_account" "ga4_reader" {
  account_id   = "ga4-ranking-reader"
  display_name = "GA4 Ranking Reader"
}

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github-pool"
  display_name              = "GitHub Actions Pool"
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-provider"
  display_name                       = "GitHub Provider"

  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.actor"      = "assertion.actor"
    "attribute.repository" = "assertion.repository"
  }

  attribute_condition = "assertion.repository == '${local.full_repo}'"

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "wif_binding" {
  service_account_id = google_service_account.ga4_reader.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.${local.g_host}/${google_iam_workload_identity_pool.github.name}/attribute.repository/${local.full_repo}"
}
