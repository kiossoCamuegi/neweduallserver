"use strict";

function publicUserDto(row) {
  if (!row) return null;
  return {
    ed_user_account_id: row.ed_user_account_id,
    ed_user_account_code: row.ed_user_account_code,
    ed_user_account_name: row.ed_user_account_name,
    ed_user_account_email: row.ed_user_account_email,
    ed_user_account_picture: row.ed_user_account_picture,
    ed_userphone: row.ed_userphone,
    ed_user_account_gender: row.ed_user_account_gender,
    ed_user_account_country: row.ed_user_account_country,
    ed_user_account_status: row.ed_user_account_status,
    ed_user_account_type: row.ed_user_account_type,
    ed_user_account_charge: row.ed_user_account_charge,
    ed_userregisterdate: row.ed_userregisterdate,
  };
}

module.exports = { publicUserDto };
